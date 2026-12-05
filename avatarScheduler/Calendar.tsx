/*
 * Vencord, a Discord client mod
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { React } from "@webpack/common";

import type { Entry } from "./queue";

const monthFormat = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "full" });
const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: "narrow" });
const week = Array.from({ length: 7 }, (_, index) => weekdayFormat.format(new Date(2024, 0, 7 + index)));

export function localInput(timestamp: number) {
    const date = new Date(timestamp);
    return new Date(timestamp - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function dayKey(date: Date) {
    return localInput(date.getTime()).slice(0, 10);
}

interface CalendarProps {
    day: string;
    queue: Entry[];
    disabled: boolean;
    onSelect(day: string): void;
}

export function Calendar({ day, queue, disabled, onSelect }: CalendarProps) {
    const [month, setMonth] = React.useState(() => new Date(day + "T12:00"));
    React.useEffect(() => setMonth(new Date(day + "T12:00")), [day]);
    const year = month.getFullYear();
    const index = month.getMonth();
    const first = new Date(year, index, 1).getDay();
    const length = new Date(year, index + 1, 0).getDate();
    const today = dayKey(new Date());
    const counts = React.useMemo(() => {
        const byDay = new Map<string, number>();
        for (const entry of queue) {
            const key = localInput(entry.at).slice(0, 10);
            byDay.set(key, (byDay.get(key) ?? 0) + 1);
        }
        return byDay;
    }, [queue]);
    const label = monthFormat.format(month);

    return <div className="vc-avatar-calendar">
        <div className="vc-avatar-calendar-header">
            <strong aria-live="polite">{label}</strong>
            <div className="vc-avatar-calendar-nav">
                <button type="button" aria-label="Previous month" onClick={() => setMonth(new Date(year, index - 1, 1))}>‹</button>
                <button type="button" aria-label="Next month" onClick={() => setMonth(new Date(year, index + 1, 1))}>›</button>
            </div>
        </div>
        <div className="vc-avatar-calendar-grid" role="group" aria-label={label}>
            {week.map((name, i) => <span className="vc-avatar-calendar-weekday" key={i} aria-hidden="true">{name}</span>)}
            {Array.from({ length: first }, (_, i) => <span key={`blank-${i}`} aria-hidden="true" />)}
            {Array.from({ length }, (_, i) => {
                const date = new Date(year, index, i + 1, 12);
                const key = dayKey(date);
                const count = counts.get(key) ?? 0;
                const description = dayFormat.format(date) + (count ? `, ${count} queued ${count === 1 ? "avatar" : "avatars"}` : "");
                return <button key={key} type="button" data-date={key} data-queued={count > 0}
                    aria-pressed={day === key} aria-current={key === today ? "date" : undefined}
                    aria-label={description} title={description} disabled={disabled || key < today}
                    onClick={() => onSelect(key)}>{i + 1}</button>;
            })}
        </div>
        <p className="vc-avatar-calendar-legend"><span aria-hidden="true" /> Queued avatars</p>
    </div>;
}
