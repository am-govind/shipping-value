import { useEffect, useMemo, useRef, useState, type ChangeEvent, type InputHTMLAttributes } from "react";
import { createPortal } from "react-dom";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function parseValue(raw: string, withTime: boolean): { year: number; month: number; day: number; hour24: number; minute: number } | null {
  if (!raw) return null;
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const hour24 = withTime && m[4] !== undefined ? Number(m[4]) : 9;
  const minute = withTime && m[5] !== undefined ? Number(m[5]) : 0;
  if (Number.isNaN(year) || Number.isNaN(month) || Number.isNaN(day)) return null;
  return { year, month, day, hour24, minute };
}

function formatIso(year: number, month: number, day: number, hour24: number, minute: number, withTime: boolean): string {
  const datePart = `${year}-${pad(month + 1)}-${pad(day)}`;
  return withTime ? `${datePart}T${pad(hour24)}:${pad(minute)}` : datePart;
}

function formatDisplay(raw: string, withTime: boolean): string {
  const parsed = parseValue(raw, withTime);
  if (!parsed) return "";
  const shortMonth = MONTHS[parsed.month]?.slice(0, 3) ?? "";
  const dateText = `${pad(parsed.day)} ${shortMonth} ${parsed.year}`;
  if (!withTime) return dateText;
  const isPm = parsed.hour24 >= 12;
  const h12 = parsed.hour24 % 12 || 12;
  return `${dateText}, ${h12}:${pad(parsed.minute)} ${isPm ? "PM" : "AM"}`;
}

export function DateTimePicker(props: InputHTMLAttributes<HTMLInputElement>) {
  const withTime = props.type === "datetime-local";
  const valueStr = typeof props.value === "string" ? props.value : "";
  const parsed = useMemo(() => parseValue(valueStr, withTime), [valueStr, withTime]);

  const now = new Date();
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(() => parsed?.year ?? now.getFullYear());
  const [viewMonth, setViewMonth] = useState(() => parsed?.month ?? now.getMonth());
  const [pos, setPos] = useState<{ top: number; left: number; width: number }>({ top: 0, left: 0, width: 300 });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
    }
  }, [parsed?.year, parsed?.month]);

  useEffect(() => {
    if (!open) return;

    function updatePosition() {
      const el = triggerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const popWidth = withTime ? 312 : 292;
      const popHeight = withTime ? 375 : 315;
      const spaceBelow = window.innerHeight - rect.bottom;
      const top = spaceBelow >= popHeight + 12 || rect.top < popHeight
        ? Math.min(rect.bottom + 6, window.innerHeight - popHeight - 8)
        : Math.max(8, rect.top - popHeight - 6);
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - popWidth - 8));
      setPos({ top, left, width: popWidth });
    }

    updatePosition();

    function onDocMouseDown(e: MouseEvent) {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, withTime]);

  function emit(nextValue: string) {
    if (!props.onChange) return;
    const syntheticEvent = {
      target: { value: nextValue, name: props.name ?? "" },
      currentTarget: { value: nextValue, name: props.name ?? "" },
    } as ChangeEvent<HTMLInputElement>;
    props.onChange(syntheticEvent);
  }

  const minParsed = useMemo(() => (typeof props.min === "string" ? parseValue(props.min, false) : null), [props.min]);
  const maxParsed = useMemo(() => (typeof props.max === "string" ? parseValue(props.max, false) : null), [props.max]);

  function isDayDisabled(year: number, month: number, day: number): boolean {
    const key = year * 10000 + month * 100 + day;
    if (minParsed) {
      const minKey = minParsed.year * 10000 + minParsed.month * 100 + minParsed.day;
      if (key < minKey) return true;
    }
    if (maxParsed) {
      const maxKey = maxParsed.year * 10000 + maxParsed.month * 100 + maxParsed.day;
      if (key > maxKey) return true;
    }
    return false;
  }

  function selectDay(day: number) {
    if (isDayDisabled(viewYear, viewMonth, day)) return;
    const h = parsed?.hour24 ?? (withTime ? new Date().getHours() : 9);
    const m = parsed?.minute ?? (withTime ? new Date().getMinutes() : 0);
    emit(formatIso(viewYear, viewMonth, day, h, m, withTime));
    if (!withTime) setOpen(false);
  }

  function updateTime(nextHour24: number, nextMinute: number) {
    const d = parsed ?? {
      year: viewYear,
      month: viewMonth,
      day: new Date().getDate(),
      hour24: 9,
      minute: 0,
    };
    emit(formatIso(d.year, d.month, d.day, nextHour24, nextMinute, true));
  }

  function prevMonth() {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function nextMonth() {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function pickNow() {
    const d = new Date();
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
    emit(formatIso(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), withTime));
    if (!withTime) setOpen(false);
  }

  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells: (number | null)[] = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const today = new Date();
  const currentHour24 = parsed?.hour24 ?? today.getHours();
  const currentMinute = parsed?.minute ?? today.getMinutes();
  const isPm = currentHour24 >= 12;
  const currentHour12 = currentHour24 % 12 || 12;

  const yearOptions = useMemo(() => {
    const base = new Date().getFullYear();
    const min = Math.min(1940, viewYear - 5);
    const max = Math.max(base + 15, viewYear + 5);
    const list: number[] = [];
    for (let y = max; y >= min; y--) list.push(y);
    return list;
  }, [viewYear]);

  const minuteOptions = useMemo(() => {
    const set = new Set<number>();
    for (let m = 0; m < 60; m += 5) set.add(m);
    set.add(currentMinute);
    return Array.from(set).sort((a, b) => a - b);
  }, [currentMinute]);

  const display = formatDisplay(valueStr, withTime);

  return (
    <div className="dtp-wrap">
      <button
        ref={triggerRef}
        type="button"
        disabled={props.disabled}
        className={`input dtp-trigger ${props.className ?? ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span className={display ? "dtp-value" : "dtp-placeholder"}>
          {display || (withTime ? "Select date & time" : "Select date")}
        </span>
        <span className="dtp-icons">
          {display && !props.required && !props.disabled && (
            <span
              role="button"
              tabIndex={-1}
              className="dtp-clear"
              title="Clear"
              onClick={(e) => {
                e.stopPropagation();
                emit("");
              }}
            >
              ×
            </span>
          )}
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
        </span>
      </button>

      {props.required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={valueStr}
          onChange={() => {}}
          className="dtp-hidden-input"
        />
      )}

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            className="dtp-popover"
            style={{ top: pos.top, left: pos.left, width: pos.width }}
            role="dialog"
            aria-label={withTime ? "Choose date and time" : "Choose date"}
          >
            <div className="dtp-header">
              <button type="button" className="dtp-nav" onClick={prevMonth} aria-label="Previous month">
                ‹
              </button>
              <div className="dtp-month-year">
                <select
                  className="dtp-select"
                  value={viewMonth}
                  onChange={(e) => setViewMonth(Number(e.target.value))}
                  aria-label="Month"
                >
                  {MONTHS.map((m, idx) => (
                    <option key={m} value={idx}>
                      {m.slice(0, 3)}
                    </option>
                  ))}
                </select>
                <select
                  className="dtp-select"
                  value={viewYear}
                  onChange={(e) => setViewYear(Number(e.target.value))}
                  aria-label="Year"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
              <button type="button" className="dtp-nav" onClick={nextMonth} aria-label="Next month">
                ›
              </button>
            </div>

            <div className="dtp-weekdays">
              {WEEKDAYS.map((w) => (
                <span key={w}>{w}</span>
              ))}
            </div>

            <div className="dtp-grid">
              {cells.map((day, idx) => {
                if (day === null) return <span key={`e-${idx}`} />;
                const isSelected =
                  parsed !== null && parsed.year === viewYear && parsed.month === viewMonth && parsed.day === day;
                const isToday =
                  today.getFullYear() === viewYear && today.getMonth() === viewMonth && today.getDate() === day;
                const disabled = isDayDisabled(viewYear, viewMonth, day);
                return (
                  <button
                    key={day}
                    type="button"
                    disabled={disabled}
                    className={`dtp-day ${isSelected ? "is-selected" : ""} ${isToday ? "is-today" : ""}`}
                    onClick={() => selectDay(day)}
                  >
                    {day}
                  </button>
                );
              })}
            </div>

            {withTime && (
              <div className="dtp-time">
                <span className="dtp-time-label">Time</span>
                <div className="dtp-time-controls">
                  <select
                    className="dtp-select"
                    value={currentHour12}
                    aria-label="Hour"
                    onChange={(e) => {
                      const h12 = Number(e.target.value);
                      const h24 = isPm ? (h12 === 12 ? 12 : h12 + 12) : (h12 === 12 ? 0 : h12);
                      updateTime(h24, currentMinute);
                    }}
                  >
                    {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h) => (
                      <option key={h} value={h}>
                        {pad(h)}
                      </option>
                    ))}
                  </select>
                  <span>:</span>
                  <select
                    className="dtp-select"
                    value={currentMinute}
                    aria-label="Minute"
                    onChange={(e) => updateTime(currentHour24, Number(e.target.value))}
                  >
                    {minuteOptions.map((m) => (
                      <option key={m} value={m}>
                        {pad(m)}
                      </option>
                    ))}
                  </select>
                  <div className="dtp-ampm">
                    <button
                      type="button"
                      className={!isPm ? "is-active" : ""}
                      onClick={() => updateTime(currentHour24 >= 12 ? currentHour24 - 12 : currentHour24, currentMinute)}
                    >
                      AM
                    </button>
                    <button
                      type="button"
                      className={isPm ? "is-active" : ""}
                      onClick={() => updateTime(currentHour24 < 12 ? currentHour24 + 12 : currentHour24, currentMinute)}
                    >
                      PM
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="dtp-footer">
              <button type="button" className="dtp-foot-btn" onClick={pickNow}>
                {withTime ? "Now" : "Today"}
              </button>
              <div className="row" style={{ gap: 6 }}>
                {!props.required && valueStr && (
                  <button
                    type="button"
                    className="dtp-foot-btn"
                    onClick={() => {
                      emit("");
                      setOpen(false);
                    }}
                  >
                    Clear
                  </button>
                )}
                <button type="button" className="dtp-foot-btn is-primary" onClick={() => setOpen(false)}>
                  Done
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
