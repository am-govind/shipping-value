"""Real-time WebSocket connection hub + Redis Pub/Sub fan-out for organization chat."""

from __future__ import annotations

import asyncio
import json
import logging
import secrets
import uuid
from collections import defaultdict

from fastapi import WebSocket

from app.core.config import get_settings

logger = logging.getLogger(__name__)

# In-process fallback store for single-use WS tickets when Redis is unavailable
_LOCAL_TICKETS: dict[str, dict] = {}


class ChatHub:
    """Tracks local WebSocket connections per (tenant_id, user_id) and fans out via Redis Pub/Sub."""

    def __init__(self) -> None:
        self._connections: dict[tuple[str, str], set[WebSocket]] = defaultdict(set)
        self._listener_task: asyncio.Task | None = None
        self._redis_pub = None

    def _sync_redis(self):
        if get_settings().queue_backend != "redis":
            return None
        try:
            import redis as sync_redis

            return sync_redis.from_url(get_settings().redis_url, decode_responses=True)
        except Exception:
            return None

    async def _async_redis(self):
        if get_settings().queue_backend != "redis":
            return None
        try:
            import redis.asyncio as aioredis

            return aioredis.from_url(get_settings().redis_url, decode_responses=True)
        except Exception:
            return None

    def is_online(self, tenant_id: uuid.UUID, user_id: uuid.UUID) -> bool:
        if self._connections.get((str(tenant_id), str(user_id))):
            return True
        client = self._sync_redis()
        if client is None:
            return False
        try:
            val = client.get(f"chat:online:{tenant_id}:{user_id}")
            return bool(val and int(val) > 0)
        except Exception:
            return False
        finally:
            client.close()

    def online_user_ids(self, tenant_id: uuid.UUID) -> set[str]:
        tid = str(tenant_id)
        local = {uid for (t, uid), conns in self._connections.items() if t == tid and conns}
        client = self._sync_redis()
        if client is None:
            return local
        try:
            prefix = f"chat:online:{tid}:"
            remote = {key[len(prefix) :] for key in client.scan_iter(match=f"{prefix}*")}
            return local | remote
        except Exception:
            return local
        finally:
            client.close()

    async def register(self, tenant_id: uuid.UUID, user_id: uuid.UUID, ws: WebSocket) -> None:
        key = (str(tenant_id), str(user_id))
        was_online = bool(self._connections.get(key))
        self._connections[key].add(ws)
        self._ensure_listener()
        r_client = await self._async_redis()
        if r_client is not None:
            try:
                rkey = f"chat:online:{tenant_id}:{user_id}"
                count = await r_client.incr(rkey)
                await r_client.expire(rkey, 3600)
                was_online = count > 1
            except Exception:
                pass
            finally:
                await r_client.aclose()
        if not was_online:
            await self.broadcast_tenant(
                tenant_id,
                {"type": "presence", "user_id": str(user_id), "is_online": True},
            )

    async def unregister(self, tenant_id: uuid.UUID, user_id: uuid.UUID, ws: WebSocket) -> None:
        key = (str(tenant_id), str(user_id))
        conns = self._connections.get(key)
        if conns:
            conns.discard(ws)
            if not conns:
                self._connections.pop(key, None)
                still_online = False
                r_client = await self._async_redis()
                if r_client is not None:
                    try:
                        rkey = f"chat:online:{tenant_id}:{user_id}"
                        remaining = await r_client.decr(rkey)
                        if remaining <= 0:
                            await r_client.delete(rkey)
                        else:
                            still_online = True
                    except Exception:
                        pass
                    finally:
                        await r_client.aclose()
                if not still_online:
                    await self.broadcast_tenant(
                        tenant_id,
                        {"type": "presence", "user_id": str(user_id), "is_online": False},
                    )

    def _ensure_listener(self) -> None:
        if self._listener_task is not None and not self._listener_task.done():
            return
        if get_settings().queue_backend != "redis":
            return
        try:
            loop = asyncio.get_running_loop()
            self._listener_task = loop.create_task(self._redis_listen_loop())
        except RuntimeError:
            pass

    async def _redis_listen_loop(self) -> None:
        try:
            import redis.asyncio as aioredis
        except Exception:
            return

        url = get_settings().redis_url
        while True:
            client = None
            pubsub = None
            try:
                client = aioredis.from_url(url, decode_responses=True)
                pubsub = client.pubsub()
                await pubsub.psubscribe("chat:tenant:*")
                async for msg in pubsub.listen():
                    if msg.get("type") != "pmessage":
                        continue
                    raw = msg.get("data")
                    if not isinstance(raw, str):
                        continue
                    envelope = json.loads(raw)
                    tenant_id = envelope.get("tenant_id")
                    target_user_ids = envelope.get("target_user_ids")
                    payload = envelope.get("payload")
                    if tenant_id and payload:
                        await self._deliver_local(tenant_id, target_user_ids, payload)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.warning("Chat Redis pubsub error: %s", exc)
                await asyncio.sleep(2)
            finally:
                if pubsub is not None:
                    try:
                        await pubsub.close()
                    except Exception:
                        pass
                if client is not None:
                    try:
                        await client.aclose()
                    except Exception:
                        pass

    async def _deliver_local(
        self,
        tenant_id: str,
        target_user_ids: list[str] | None,
        payload: dict,
    ) -> None:
        text = json.dumps(payload)
        dead: list[tuple[tuple[str, str], WebSocket]] = []
        for (tid, uid), conns in list(self._connections.items()):
            if tid != tenant_id:
                continue
            if target_user_ids is not None and uid not in target_user_ids:
                continue
            for ws in list(conns):
                try:
                    await ws.send_text(text)
                except Exception:
                    dead.append(((tid, uid), ws))
        for key, ws in dead:
            if key in self._connections:
                self._connections[key].discard(ws)
                if not self._connections[key]:
                    self._connections.pop(key, None)

    async def publish(
        self,
        tenant_id: uuid.UUID,
        target_user_ids: list[uuid.UUID] | None,
        payload: dict,
    ) -> None:
        tid = str(tenant_id)
        targets = [str(u) for u in target_user_ids] if target_user_ids is not None else None
        if get_settings().queue_backend == "redis":
            try:
                import redis.asyncio as aioredis

                if self._redis_pub is None:
                    self._redis_pub = aioredis.from_url(get_settings().redis_url, decode_responses=True)
                envelope = json.dumps({"tenant_id": tid, "target_user_ids": targets, "payload": payload})
                await self._redis_pub.publish(f"chat:tenant:{tid}", envelope)
                return
            except Exception as exc:
                logger.warning("Chat Redis publish fallback to local: %s", exc)
        await self._deliver_local(tid, targets, payload)

    async def broadcast_tenant(self, tenant_id: uuid.UUID, payload: dict) -> None:
        await self.publish(tenant_id, None, payload)

    def publish_sync(
        self,
        tenant_id: uuid.UUID,
        target_user_ids: list[uuid.UUID] | None,
        payload: dict,
    ) -> None:
        """Called from synchronous FastAPI endpoints to fan out events immediately."""
        tid = str(tenant_id)
        targets = [str(u) for u in target_user_ids] if target_user_ids is not None else None
        if get_settings().queue_backend == "redis":
            try:
                import redis as sync_redis

                client = sync_redis.from_url(get_settings().redis_url, decode_responses=True)
                envelope = json.dumps({"tenant_id": tid, "target_user_ids": targets, "payload": payload})
                client.publish(f"chat:tenant:{tid}", envelope)
                client.close()
                return
            except Exception as exc:
                logger.warning("Chat sync Redis publish fallback: %s", exc)
        try:
            loop = asyncio.get_running_loop()
            loop.create_task(self._deliver_local(tid, targets, payload))
        except RuntimeError:
            pass


hub = ChatHub()


def issue_ws_ticket(user_id: uuid.UUID, tenant_id: uuid.UUID, branch_id: uuid.UUID | None) -> str:
    ticket = secrets.token_urlsafe(24)
    payload = {
        "user_id": str(user_id),
        "tenant_id": str(tenant_id),
        "branch_id": str(branch_id) if branch_id else None,
    }
    if get_settings().queue_backend == "redis":
        try:
            import redis as sync_redis

            client = sync_redis.from_url(get_settings().redis_url, decode_responses=True)
            client.setex(f"chat:ws_ticket:{ticket}", 30, json.dumps(payload))
            client.close()
            return ticket
        except Exception:
            pass
    _LOCAL_TICKETS[ticket] = payload
    return ticket


def consume_ws_ticket(ticket: str) -> dict | None:
    if not ticket:
        return None
    if get_settings().queue_backend == "redis":
        try:
            import redis as sync_redis

            client = sync_redis.from_url(get_settings().redis_url, decode_responses=True)
            key = f"chat:ws_ticket:{ticket}"
            raw = client.getdel(key)
            client.close()
            if raw:
                return json.loads(raw)
        except Exception:
            pass
    return _LOCAL_TICKETS.pop(ticket, None)
