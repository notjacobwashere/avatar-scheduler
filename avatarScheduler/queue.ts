/*
 * Vencord, a Discord client mod
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as DataStore from "@api/DataStore";
import { Logger } from "@utils/Logger";
import { FluxDispatcher, RestAPI, UserStore } from "@webpack/common";

export interface Entry {
    id: string;
    image: string;
    at: number;
    attempts: number;
    retryAt?: number;
    error?: string;
}

interface QueueState {
    entries: Entry[];
    cooldownUntil?: number;
}

const logger = new Logger("AvatarScheduler");
const channel = new BroadcastChannel("vc-avatar-scheduler");
const listeners = new Set<(account: string) => void>();
const key = (account: string) => `vc-avatar-scheduler:${account}`;
const minute = 60_000;
const retryDelay = 5000;
const maxTimeout = 2 ** 31 - 1;

channel.onmessage = ({ data }) => {
    if (typeof data !== "string") return;
    notify(data);
    if (data === activeAccount) wake();
};

function notify(account: string) {
    for (const listener of listeners) listener(account);
}

export function subscribe(listener: (account: string) => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

async function readState(account: string): Promise<QueueState> {
    const state = await DataStore.get<QueueState | Entry[]>(key(account));
    return Array.isArray(state) ? { entries: state } : state ?? { entries: [] };
}

export async function readQueue(account: string): Promise<Entry[]> {
    const { entries, cooldownUntil = 0 } = await readState(account);
    return entries.map(entry => !entry.error && cooldownUntil > entry.at
        ? { ...entry, retryAt: Math.max(entry.retryAt ?? 0, cooldownUntil) }
        : entry).sort((a, b) => a.at - b.at);
}

async function writeState(account: string, state: QueueState) {
    await DataStore.set(key(account), state);
    notify(account);
    channel.postMessage(account);
}

export function editQueue(account: string, change: (entries: Entry[]) => Entry[]) {
    return navigator.locks.request(key(account), async () => {
        const state = await readState(account);
        if (UserStore.getCurrentUser()?.id !== account) throw new Error("The active Discord account changed.");
        // Keep acknowledged uploads reconciled even when the previous local write failed.
        const updated = reconcile(account, state);
        await writeState(account, { ...updated, entries: change(updated.entries) });
        pendingWrites.delete(account);
        wake();
    });
}

function uploadFailure(entry: Entry, cause: unknown) {
    const failure = cause as { status?: number; body?: { retry_after?: number }; } | undefined;
    const status = failure?.status ?? 0;
    const attempts = entry.attempts + 1;
    const seconds = failure?.body?.retry_after;
    const delay = typeof seconds === "number" && Number.isFinite(seconds) ? seconds * 1000 : 0;
    const retryAt = Date.now() + Math.max(delay, minute * attempts);
    const updated: Entry = {
        ...entry,
        attempts,
        retryAt: undefined,
        error: status === 429 ? "Discord rate-limited the upload. Reschedule to try again."
            : status > 0 ? `Discord rejected the avatar change (HTTP ${status}).`
                : "The upload could not be confirmed. Check your avatar before rescheduling."
    };
    if (attempts < 5 && (status === 429 || status === 0 || status >= 500)) {
        return { entry: { ...updated, retryAt, error: undefined }, cooldownUntil: status === 429 ? retryAt : undefined };
    }
    return { entry: updated, cooldownUntil: status === 429 ? retryAt : undefined };
}

function nextJob({ entries, cooldownUntil = 0 }: QueueState, now: number) {
    let newest: Entry | undefined;
    let future = Infinity;
    for (const entry of entries) {
        if (entry.error) continue;
        if (entry.at > now) future = Math.min(future, entry.at);
        else if (!newest || entry.at >= newest.at) newest = entry;
    }
    // Recheck at the next scheduled time if it can supersede an avatar waiting to retry.
    const earliest = newest ? Math.min(future, Math.max(now, newest.retryAt ?? 0)) : future;
    return { entry: newest, at: Math.max(earliest, cooldownUntil) };
}

interface UploadResult {
    replaced: Set<string>;
    retry?: Entry;
    cooldownUntil?: number;
}

const pendingWrites = new Map<string, UploadResult>();

function reconcile(account: string, state: QueueState): QueueState {
    const result = pendingWrites.get(account);
    if (!result) return state;
    const { replaced, retry, cooldownUntil } = result;
    return {
        entries: state.entries.flatMap(entry => {
            if (!replaced.has(entry.id)) return [entry];
            return retry?.id === entry.id ? [retry] : [];
        }),
        cooldownUntil: Math.max(state.cooldownUntil ?? 0, cooldownUntil ?? 0)
    };
}

async function processAccount(account: string) {
    const stored = await readState(account);
    const state = reconcile(account, stored);
    if (state !== stored) {
        await writeState(account, state);
        pendingWrites.delete(account);
    }

    const now = Date.now();
    const { entry, at } = nextJob(state, now);
    if (!entry || at > now) return at;
    if (!enabled || !navigator.onLine || UserStore.getCurrentUser()?.id !== account) return Infinity;

    // Only the final scheduled avatar for this batch is meaningful after a missed window.
    const replaced = new Set(state.entries.filter(item => !item.error && item.at <= now).map(item => item.id));
    let user;
    try {
        ({ body: user } = await RestAPI.patch({ url: "/users/@me", body: { avatar: entry.image } }));
        pendingWrites.set(account, { replaced, cooldownUntil: Date.now() + minute });
    } catch (error) {
        const { entry: retry, cooldownUntil } = uploadFailure(entry, error);
        pendingWrites.set(account, { replaced, retry, cooldownUntil });
    }

    const updated = reconcile(account, state);
    await writeState(account, updated);
    pendingWrites.delete(account);
    if (user?.id === account && UserStore.getCurrentUser()?.id === account) {
        await FluxDispatcher.dispatch({ type: "CURRENT_USER_UPDATE", user });
    }
    return nextJob(updated, Date.now()).at;
}

let timer: ReturnType<typeof setTimeout> | undefined;
let enabled = false;
let processing = false;
let refresh = false;
let activeAccount: string | undefined;

function arm(at: number) {
    clearTimeout(timer);
    timer = Number.isFinite(at) ? setTimeout(() => void run(), Math.min(maxTimeout, Math.max(0, at - Date.now()))) : undefined;
}

function wake() {
    if (!enabled) return;
    if (processing) refresh = true;
    else arm(Date.now());
}

function accountChanged() {
    const account = UserStore.getCurrentUser()?.id;
    if (account === activeAccount) return;
    activeAccount = account;
    wake();
}

async function run() {
    const account = activeAccount;
    if (!account || !enabled || processing || !navigator.onLine) return;
    processing = true;
    let next = Infinity;
    try {
        next = await navigator.locks.request(key(account), { ifAvailable: true }, lock =>
            lock ? processAccount(account) : Date.now() + retryDelay);
    } catch (error) {
        logger.error("Could not process the avatar queue", error);
        next = Date.now() + retryDelay;
    } finally {
        processing = false;
        if (enabled) arm(refresh ? Date.now() : next);
        refresh = false;
    }
}

export function start() {
    if (enabled) return;
    enabled = true;
    activeAccount = UserStore.getCurrentUser()?.id;
    UserStore.addChangeListener(accountChanged);
    window.addEventListener("online", wake);
    window.addEventListener("focus", wake);
    wake();
}

export function stop() {
    if (!enabled) return;
    enabled = false;
    refresh = false;
    clearTimeout(timer);
    timer = undefined;
    UserStore.removeChangeListener(accountChanged);
    window.removeEventListener("online", wake);
    window.removeEventListener("focus", wake);
}
