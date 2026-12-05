/*
 * Vencord, a Discord client mod
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./style.css";

import { Button } from "@components/Button";
import ErrorBoundary from "@components/ErrorBoundary";
import definePlugin from "@utils/types";
import type { RenderModalProps } from "@vencord/discord-types";
import { Modal, openModal, React, useStateFromStores, UserStore } from "@webpack/common";
import type { FormEvent, PointerEvent } from "react";

import { Calendar, localInput } from "./Calendar";
import { editQueue, Entry, readQueue, start, stop, subscribe } from "./queue";

const edge = 512;
const formatter = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "short" });

function tomorrow() {
    const date = new Date();
    date.setDate(date.getDate() + 1);
    return localInput(date.getTime()).slice(0, 10);
}

function AvatarCrop({ image, canvas }: { image: HTMLImageElement; canvas: React.RefObject<HTMLCanvasElement | null>; }) {
    const [zoom, setZoom] = React.useState(1);
    const [offset, setOffset] = React.useState({ x: 0, y: 0 });
    const drag = React.useRef<{ id: number; x: number; y: number; ratio: number; } | null>(null);
    const scale = edge / Math.min(image.naturalWidth, image.naturalHeight) * zoom;
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    const clamp = (value: number, size: number) => Math.min((size - edge) / 2, Math.max((edge - size) / 2, value));

    React.useLayoutEffect(() => {
        const ctx = canvas.current?.getContext("2d");
        if (!ctx) return;
        ctx.clearRect(0, 0, edge, edge);
        ctx.drawImage(image, (edge - width) / 2 + clamp(offset.x, width),
            (edge - height) / 2 + clamp(offset.y, height), width, height);
    }, [image, width, height, offset]);

    function move(x: number, y: number) {
        setOffset(previous => ({ x: clamp(previous.x + x, width), y: clamp(previous.y + y, height) }));
    }

    function onPointerMove(event: PointerEvent<HTMLCanvasElement>) {
        const previous = drag.current;
        if (previous?.id !== event.pointerId) return;
        move((event.clientX - previous.x) * previous.ratio, (event.clientY - previous.y) * previous.ratio);
        previous.x = event.clientX;
        previous.y = event.clientY;
    }

    return <div className="vc-avatar-scheduler-crop">
        <div className="vc-avatar-scheduler-preview">
            <canvas ref={canvas} width={edge} height={edge} tabIndex={0}
                aria-label="Avatar crop preview. Drag or use the arrow keys to reposition."
                onPointerDown={event => {
                    if (event.button !== 0 || drag.current) return;
                    const { width } = event.currentTarget.getBoundingClientRect();
                    if (!width) return;
                    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, ratio: edge / width };
                    event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={onPointerMove}
                onLostPointerCapture={() => { drag.current = null; }}
                onKeyDown={event => {
                    const steps: Record<string, [number, number]> = {
                        ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8]
                    };
                    const step = steps[event.key];
                    if (!step) return;
                    event.preventDefault();
                    move(...step);
                }} />
        </div>
        <label>Zoom <input type="range" min={1} max={4} step={0.01} value={zoom}
            onChange={event => {
                const value = event.currentTarget.valueAsNumber;
                setOffset(previous => ({
                    x: clamp(previous.x * value / zoom, width * value / zoom),
                    y: clamp(previous.y * value / zoom, height * value / zoom)
                }));
                setZoom(value);
            }} /></label>
    </div>;
}

function QueueView({ account }: { account: string; }) {
    const [queue, setQueue] = React.useState<Entry[] | null>(null);
    const [selected, select] = React.useState<string | null>(null);
    const [day, setDay] = React.useState(tomorrow);
    const [time, setTime] = React.useState("00:00");
    const [image, setImage] = React.useState<{ source: HTMLImageElement; version: number; } | null>(null);
    const [loading, setLoading] = React.useState(false);
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState("");
    const canvas = React.useRef<HTMLCanvasElement>(null);
    const fileInput = React.useRef<HTMLInputElement>(null);
    const fileVersion = React.useRef(0);
    const entry = queue?.find(item => item.id === selected);

    React.useEffect(() => {
        let version = 0;
        const refresh = () => {
            const request = ++version;
            void readQueue(account).then(items => {
                if (request === version) setQueue(items);
            }, () => {
                if (request === version) setError("Could not read the local avatar queue.");
            });
        };
        const unsubscribe = subscribe(changedAccount => {
            if (changedAccount === account) refresh();
        });
        refresh();
        return () => {
            ++version;
            ++fileVersion.current;
            unsubscribe();
        };
    }, [account]);

    async function load(file: File) {
        const version = ++fileVersion.current;
        setImage(null);
        setError("");
        if (file.size > 20 * 1024 * 1024) {
            setLoading(false);
            setError("Choose an image under 20 MB.");
            return;
        }
        setLoading(true);
        const url = URL.createObjectURL(file);
        try {
            const source = new Image();
            source.src = url;
            await source.decode();
            if (version === fileVersion.current) setImage({ source, version });
        } catch {
            if (version === fileVersion.current) setError("That image could not be opened.");
        } finally {
            URL.revokeObjectURL(url);
            if (version === fileVersion.current) setLoading(false);
        }
    }

    function reset() {
        if (fileInput.current) fileInput.current.value = "";
        select(null);
        setDay(tomorrow());
        setTime("00:00");
        setImage(null);
        setError("");
    }

    async function update(change: (items: Entry[]) => Entry[]) {
        setBusy(true);
        setError("");
        try {
            await editQueue(account, change);
            reset();
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Could not save the local avatar queue.");
        } finally {
            setBusy(false);
        }
    }

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (busy || loading || !queue || (selected && !entry)) return;
        const when = `${day}T${time}`;
        const at = new Date(when).getTime();
        if (!Number.isFinite(at) || at <= Date.now() || localInput(at) !== when) {
            setError("Choose a valid future date and time.");
            return;
        }
        if (entry) {
            void update(items => {
                if (at <= Date.now()) throw new Error("Choose a future date and time.");
                if (!items.some(item => item.id === entry.id)) throw new Error("This avatar already left the queue.");
                return [...items.filter(item => item.id !== entry.id), { id: entry.id, image: entry.image, at, attempts: 0 }];
            });
            return;
        }
        const cropped = canvas.current?.toDataURL("image/png");
        if (!cropped) return;
        void update(items => {
            if (at <= Date.now()) throw new Error("Choose a future date and time.");
            return [...items, { id: crypto.randomUUID(), image: cropped, at, attempts: 0 }];
        });
    }

    return <div className="vc-avatar-scheduler">
        <div className="vc-avatar-scheduler-queue-heading">
            <h3>Upcoming avatars</h3>
            {queue && <span>{queue.length} queued</span>}
        </div>
        <div className="vc-avatar-scheduler-row" role="group" aria-label="Scheduled avatars">
            {queue?.map(item => {
                const time = formatter.format(item.at);
                return <button key={item.id} type="button" disabled={busy || loading}
                    aria-pressed={selected === item.id} title={item.error ? `${time} · ${item.error}` : time}
                    aria-label={`Edit avatar scheduled for ${time}${item.error ? `, ${item.error}` : ""}`}
                    onClick={() => {
                        select(item.id);
                        const [date, clock] = localInput(item.at).split("T");
                        setDay(date);
                        setTime(clock);
                        setError("");
                    }}>
                    <img src={item.image} alt="" loading="lazy" decoding="async" />
                    {item.error && <span aria-hidden="true">!</span>}
                </button>;
            })}
            {queue?.length === 0 && <p>No avatars scheduled.</p>}
            {!queue && !error && <p>Loading queue…</p>}
        </div>
        <form onSubmit={submit}>
            <div className="vc-avatar-scheduler-panels">
                <section className="vc-avatar-scheduler-panel">
                    <h3>{selected ? "Edit avatar" : "Avatar image"}</h3>
                    {selected ? <>
                        {entry && <img className="vc-avatar-scheduler-selected" src={entry.image} alt="Selected avatar" />}
                        {entry?.error && <p role="status">{entry.error}</p>}
                        {entry?.retryAt && entry.retryAt > Date.now() && <p role="status">Next upload attempt after {formatter.format(entry.retryAt)}.</p>}
                        {!entry && <p role="status">This avatar has left the queue.</p>}
                    </> : <>
                        <label className="vc-avatar-scheduler-upload">
                            <span>Choose image</span>
                            <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" disabled={busy}
                                onChange={event => {
                                    const file = event.currentTarget.files?.[0];
                                    if (file) void load(file);
                                }} />
                        </label>
                        {loading && <p role="status">Opening image…</p>}
                        {image && <AvatarCrop key={image.version} image={image.source} canvas={canvas} />}
                    </>}
                </section>
                <section className="vc-avatar-scheduler-panel">
                    <h3>Schedule</h3>
                    <Calendar day={day} queue={queue ?? []} disabled={busy} onSelect={date => {
                        setDay(date);
                        setError("");
                    }} />
                    <label className="vc-avatar-scheduler-time">Local time <input type="time" required disabled={busy} value={time}
                        onChange={event => setTime(event.currentTarget.value)} /></label>
                </section>
            </div>
            {error && <p className="vc-avatar-scheduler-error" role="alert">{error}</p>}
            <div className="vc-avatar-scheduler-footer">
                <p>Keep Discord open and signed in for scheduled changes.</p>
                <div className="vc-avatar-scheduler-actions">
                    {entry && <Button type="button" variant="dangerSecondary" disabled={busy}
                        onClick={() => void update(items => items.filter(item => item.id !== entry.id))}>Remove</Button>}
                    {selected && <Button type="button" variant="secondary" disabled={busy} onClick={reset}>Add another</Button>}
                    <Button type="submit" disabled={busy || loading || !queue || !(selected ? entry : image)}>
                        {selected ? "Save time" : "Queue avatar"}
                    </Button>
                </div>
            </div>
        </form>
    </div>;
}

const QueueModal = ErrorBoundary.wrap((props: RenderModalProps) => {
    const account = useStateFromStores([UserStore], () => UserStore.getCurrentUser()?.id);
    return <Modal {...props} title="Avatar queue" size="lg">
        {account ? <QueueView key={account} account={account} /> : <p>Sign in to Discord to manage your avatar queue.</p>}
    </Modal>;
});

export default definePlugin({
    name: "AvatarScheduler",
    description: "Crop and queue Discord avatars to change at scheduled times.",
    authors: [{ name: "AvatarScheduler contributors", id: 0n }],
    settingsAboutComponent: ErrorBoundary.wrap(() => <Button onClick={() => openModal(props => <QueueModal {...props} />)}>
        Open avatar queue
    </Button>),
    start,
    stop
});
