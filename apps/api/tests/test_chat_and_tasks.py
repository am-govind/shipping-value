"""Integration tests for Chat (REST + WebSocket + cursor pagination), Tasks, and Site Visits."""

import unittest
import uuid

from support import TestHarness


class ChatTasksAndVisitsTests(unittest.TestCase):
    def setUp(self) -> None:
        self.h = TestHarness()

    def tearDown(self) -> None:
        self.h.close()

    def test_chat_rooms_cursor_pagination_read_and_websocket(self) -> None:
        acq_h = self.h.headers("acq@acme.test")
        admin_h = self.h.headers("admin@acme.test")
        admin_id = str(self.h.users["admin@acme.test"].id)

        # Default rooms fast-path
        rooms_r = self.h.client.get("/api/v1/chat/rooms", headers=acq_h)
        self.assertEqual(rooms_r.status_code, 200, rooms_r.text)
        self.assertGreaterEqual(len(rooms_r.json()), 1)

        # Direct room
        dm_r = self.h.client.post(
            "/api/v1/chat/rooms/direct",
            headers=acq_h,
            json={"user_id": admin_id},
        )
        self.assertEqual(dm_r.status_code, 200, dm_r.text)
        room = dm_r.json()
        room_id = room["id"]

        # Send 3 messages
        msgs = []
        for idx in range(1, 4):
            mr = self.h.client.post(
                f"/api/v1/chat/rooms/{room_id}/messages",
                headers=acq_h,
                json={"body": f"Message {idx}"},
            )
            self.assertEqual(mr.status_code, 200, mr.text)
            msgs.append(mr.json())

        # Cursor pagination before m3 returns m1 and m2
        page = self.h.client.get(
            f"/api/v1/chat/rooms/{room_id}/messages",
            headers=admin_h,
            params={"before_id": msgs[2]["id"], "limit": 10},
        )
        self.assertEqual(page.status_code, 200, page.text)
        self.assertEqual([m["body"] for m in page.json()], ["Message 1", "Message 2"])

        # Unknown before_id cursor returns 404
        bad_cursor = self.h.client.get(
            f"/api/v1/chat/rooms/{room_id}/messages",
            headers=admin_h,
            params={"before_id": str(uuid.uuid4())},
        )
        self.assertEqual(bad_cursor.status_code, 404, bad_cursor.text)

        # Mark read
        read_r = self.h.client.post(f"/api/v1/chat/rooms/{room_id}/read", headers=admin_h)
        self.assertEqual(read_r.status_code, 204, read_r.text)

        # WebSocket ticket + connect + message send
        ticket_r = self.h.client.post("/api/v1/chat/ws-ticket", headers=acq_h)
        self.assertEqual(ticket_r.status_code, 200, ticket_r.text)
        ticket = ticket_r.json()["ticket"]

        with self.h.client.websocket_connect(
            f"/api/v1/ws/chat?ticket={ticket}&tenant_id={self.h.tenant_a.id}"
        ) as ws:
            presence = ws.receive_json()
            self.assertEqual(presence.get("type"), "presence")
            ws.send_json({"type": "typing", "room_id": room_id, "is_typing": True})
            ws.send_json({"type": "message.send", "room_id": room_id, "body": "Live WS message"})
            evt = ws.receive_json()
            self.assertEqual(evt.get("type"), "message.new")
            self.assertEqual(evt["message"]["body"], "Live WS message")

    def test_tasks_idempotency_and_site_visits_lifecycle(self) -> None:
        acq_h = self.h.headers("acq@acme.test")

        # Task creation + client_ref idempotency
        t1 = self.h.client.post(
            "/api/v1/tasks",
            headers=acq_h,
            json={"title": "Collect 7/12 extract", "priority": "high", "client_ref": "offline-task-001"},
        )
        self.assertEqual(t1.status_code, 201, t1.text)
        t2 = self.h.client.post(
            "/api/v1/tasks",
            headers=acq_h,
            json={"title": "Collect 7/12 extract", "priority": "high", "client_ref": "offline-task-001"},
        )
        self.assertEqual(t2.status_code, 201, t2.text)
        self.assertEqual(t1.json()["id"], t2.json()["id"])

        upd = self.h.client.patch(
            f"/api/v1/tasks/{t1.json()['id']}",
            headers=acq_h,
            json={"status": "done"},
        )
        self.assertEqual(upd.status_code, 200, upd.text)
        self.assertEqual(upd.json()["status"], "done")

        # Site Visit lifecycle
        prop = self.h.client.post(
            "/api/v1/properties",
            headers=acq_h,
            json={"name": "Field Visit Plot", "land_type": "agricultural"},
        ).json()

        visit_r = self.h.client.post(
            "/api/v1/site-visits",
            headers=acq_h,
            json={
                "property_id": prop["id"],
                "title": "Boundary Inspection",
                "scheduled_start": "2026-02-01T10:00:00Z",
                "scheduled_end": "2026-02-01T11:30:00Z",
                "client_ref": "offline-visit-001",
            },
        )
        self.assertEqual(visit_r.status_code, 201, visit_r.text)
        visit = visit_r.json()
        self.assertEqual(visit["status"], "scheduled")

        ci = self.h.client.post(
            f"/api/v1/site-visits/{visit['id']}/check-in",
            headers=acq_h,
            json={"latitude": 12.9716, "longitude": 77.5946, "accuracy_m": 5.0},
        )
        self.assertEqual(ci.status_code, 200, ci.text)
        self.assertEqual(ci.json()["status"], "in_progress")

        co = self.h.client.post(
            f"/api/v1/site-visits/{visit['id']}/check-out",
            headers=acq_h,
            json={"latitude": 12.9717, "longitude": 77.5947, "accuracy_m": 4.0},
        )
        self.assertEqual(co.status_code, 200, co.text)
        self.assertEqual(co.json()["status"], "completed")

        note = self.h.client.post(
            f"/api/v1/site-visits/{visit['id']}/notes",
            headers=acq_h,
            json={"body": "North boundary pillar intact", "category": "survey"},
        )
        self.assertEqual(note.status_code, 201, note.text)

        fu = self.h.client.post(
            f"/api/v1/site-visits/{visit['id']}/follow-up-tasks",
            headers=acq_h,
            json={"title": "Upload survey sketch", "priority": "medium"},
        )
        self.assertEqual(fu.status_code, 201, fu.text)
        self.assertEqual(fu.json()["site_visit_id"], visit["id"])
