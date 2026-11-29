// The tracker's connection, pushed by the launcher, and what follows from it.
import { createMemo, createRoot, createSignal } from "solid-js";

import { type TrackerHint, type TrackerItem, type TrackerSeed, type TrackerStatus, api } from "../lib/api";
import { inLauncher, on } from "../lib/bridge";
import { type Check, buildChecks, buildPrerequisites } from "./checks";
import {
	LEVEL_UP,
	PROGRESSIVE_LEVEL_CAP,
	type Requirement,
	evaluate,
	explain,
	explainLocation,
	levelAskedBy,
	levelItemCount,
	reachableRegions,
} from "./logic";
import type { SlotData, TrackerData } from "./types";

/**
 * Checked, in logic, in logic at a level the character has yet to reach, doable out of logic, out of logic, or unknown
 * for a seed without rules. And for a spell's trainer, in logic elsewhere: at another of its trainers but not this one.
 * A prerequisite is in logic when the character can do it now, out of logic otherwise.
 */
export type CheckState = "checked" | "available" | "levelUp" | "sequenceBreak" | "elsewhere" | "blocked" | "unknown";

const [status, setStatus] = createSignal<TrackerStatus>({ status: "disconnected", error: null });
const [seed, setSeed] = createSignal<TrackerSeed | null>(null);
const [items, setItems] = createSignal<TrackerItem[]>([]);
const [checked, setChecked] = createSignal<ReadonlySet<number>>(new Set());
const [hints, setHints] = createSignal<TrackerHint[]>([]);
const [gender, setGender] = createSignal<number | null>(null);
const [characterLevel, setCharacterLevel] = createSignal<number | null>(null);
const [completedQuests, setCompletedQuests] = createSignal<ReadonlySet<number>>(new Set());
const [data, setData] = createSignal<TrackerData | null>(null);

export { characterLevel, gender, hints, items, seed, setData, status };

let initialized: Promise<void> | undefined;

/** Starts following the launcher's connection, once. */
export function initTracker() {
	if (!inLauncher) return Promise.resolve();
	initialized ??= (async () => {
		on<TrackerStatus>("tracker.status", (value) => {
			setStatus(value);
			// The launcher forgets the seed with its connection, and sends the next one once connected
			if (value.status !== "connected") applySeed(null);
		});
		on<TrackerSeed>("tracker.seed", applySeed);
		on<TrackerItem[]>("tracker.items", (received) =>
			setItems((current) => {
				const next = [...current];
				for (const item of received) next[item.index] = item;
				return next;
			}),
		);
		on<number[]>("tracker.checked", (ids) => setChecked((current) => new Set([...current, ...ids])));
		on<TrackerHint[]>("tracker.hints", (next) => setHints((current) => keepUnchanged(current, next)));
		on<number | null>("tracker.gender", setGender);
		on<number | null>("tracker.level", setCharacterLevel);
		on<number[]>("tracker.completedQuests", (ids) => setCompletedQuests(new Set(ids)));
		const [currentStatus, currentSeed] = await Promise.all([api.tracker.getStatus(), api.tracker.getSeed()]);
		setStatus(currentStatus);
		applySeed(currentSeed);
	})();
	return initialized;
}

/**
 * The room's hints, keeping the ones that didn't change as they were: it sends them all on each change, and the
 * lists only redraw the rows of new objects.
 */
function keepUnchanged(current: TrackerHint[], next: TrackerHint[]) {
	const key = (hint: TrackerHint) => `${hint.findingPlayer}:${hint.location}`;
	const previous = new Map(current.map((hint) => [key(hint), hint]));
	return next.map((hint) => {
		const kept = previous.get(key(hint));
		const same = kept && (Object.keys(hint) as (keyof TrackerHint)[]).every((field) => kept[field] === hint[field]);
		return same ? kept : hint;
	});
}

function applySeed(value: TrackerSeed | null) {
	setSeed(value);
	setItems(value?.items ?? []);
	setChecked(new Set(value?.checked ?? []));
	setHints(value?.hints ?? []);
	setGender(value?.gender ?? null);
	setCharacterLevel(value?.level ?? null);
	setCompletedQuests(new Set(value?.completedQuests ?? []));
}

const derived = createRoot(() => {
	const slotData = createMemo(() =>
		status().status === "connected" ? (seed()?.slotData as SlotData | undefined) : undefined,
	);

	/** How many of each item the slot holds, by name. */
	const counts = createMemo(() => {
		const result = new Map<string, number>();
		for (const item of items()) if (item) result.set(item.name, (result.get(item.name) ?? 0) + 1);
		return result;
	});

	/**
	 * The character's level, as the game reports it. Until it does, the level items': their count is the levels past the
	 * one the character starts at, or only how far it may go with a Progressive Level Cap.
	 */
	const level = createMemo(() => characterLevel() ?? levelItemCount(counts()) + 1);

	const reachable = createMemo(() => {
		const logic = slotData()?.logic;
		return logic ? reachableRegions(logic, counts()) : null;
	});

	// The seed only expects a check from its level on, but the character can take some on earlier (Check.doableLevel):
	// a quest as soon as the quest log shows it and the quests before it orange, a dungeon's achievement and bosses as
	// soon as the Dungeon Finder lets it in, a faction leader, a flight path or a subzone to explore as soon as it holds
	// their zones. Hence every level, for the checks that only wait on levels:
	// that opens every level bracket up to the level cap, so only the check's own rule is left to hold.
	const anyLevelCounts = createMemo(() => {
		const slot = slotData();
		return slot
			? new Map(counts()).set(LEVEL_UP, slot.maxlevel - 1).set(PROGRESSIVE_LEVEL_CAP, slot.maxlevel - 1)
			: null;
	});

	// Most quests share their rule with others, so each rule is evaluated once
	const ruleResults = createMemo(() => slotData()?.logic?.rules.map((rule) => evaluate(rule, counts())) ?? []);

	/** Each location's region and rule. */
	const locationLogic = createMemo(
		() => new Map(slotData()?.logic?.locations.map(([id, region, rule]) => [id, { region, rule }])),
	);

	const checks = createMemo<Check[]>(() => {
		const current = slotData();
		const tracker = data();
		return current && tracker ? buildChecks(tracker, current, seed()!.locations, seed()!.itemNames) : [];
	});

	const prerequisiteQuests = createMemo(() => {
		const current = slotData();
		const tracker = data();
		return current && tracker
			? buildPrerequisites(tracker, current, seed()!.itemNames, checks(), checked(), completedQuests())
			: { prerequisites: [], openedBy: new Map<number, string>() };
	});
	const prerequisites = createMemo<Check[]>(() => prerequisiteQuests().prerequisites);
	const openedBy = createMemo(() => prerequisiteQuests().openedBy);

	/** The level the entrances into each region ask for, by region. */
	const regionLevels = createMemo(() => {
		const logic = slotData()?.logic;
		const result = new Map<number, number>();
		for (const [, to, rule] of logic?.entrances ?? [])
			result.set(to, Math.max(result.get(to) ?? 1, levelAskedBy(logic!.rules[rule])));
		return result;
	});

	const states = createMemo(() => {
		const done = checked();
		const reported = characterLevel();
		const regions = reachable();
		const results = ruleResults();
		const logic = slotData()?.logic;
		const anyLevel = anyLevelCounts();
		const anyLevelResults = new Map<number, boolean>();
		const holdsAtAnyLevel = (rule: number) => {
			if (!anyLevelResults.has(rule)) anyLevelResults.set(rule, evaluate(logic!.rules[rule], anyLevel!));
			return anyLevelResults.get(rule)!;
		};
		const stateOf = (check: Check): CheckState => {
			const entry = locationLogic().get(check.id);
			if (done.has(check.id)) return "checked";
			if (!regions || !entry) return "unknown";
			if (results[entry.rule] && regions.has(entry.region)) {
				// In logic only means the level items allow the level: with a Progressive Level Cap, not that it's reached
				const asked = Math.max(regionLevels().get(entry.region) ?? 1, levelAskedBy(logic!.rules[entry.rule]));
				// A level check is earned by the experience of the level below it
				const needed = check.group === "levels" ? asked - 1 : Math.min(asked, check.doableLevel ?? asked);
				return reported != null && reported < needed ? "levelUp" : "available";
			}
			if (check.doableLevel != null && level() >= check.doableLevel && holdsAtAnyLevel(entry.rule))
				return "sequenceBreak";
			return "blocked";
		};
		return new Map(checks().map((check) => [check.id, stateOf(check)]));
	});

	/** The zone items' names, by zone id. */
	const zoneItems = createMemo(() => {
		const names = seed()?.itemNames ?? {};
		return new Map(slotData()?.items.zones.map(([item, zone]) => [zone, names[item]]));
	});

	/**
	 * The states of the spell checks at each of their trainers, by location id then zone. A check in logic is in logic
	 * at a trainer when its rule holds without the other trainers' zones, and in logic elsewhere otherwise.
	 */
	const trainerStates = createMemo(() => {
		const logic = slotData()?.logic;
		const result = new Map<number, Map<number, CheckState>>();
		for (const check of checks()) {
			if (!check.trainers) continue;
			const state = states().get(check.id) ?? "unknown";
			const entry = locationLogic().get(check.id);
			const byZone = new Map<number, CheckState>();
			for (const { zone } of check.trainers) {
				if (byZone.has(zone)) continue;
				if (state !== "available" || !logic || !entry) {
					byZone.set(zone, state);
					continue;
				}
				const without = new Map(counts());
				for (const other of check.trainers)
					if (other.zone !== zone) without.delete(zoneItems().get(other.zone)!);
				byZone.set(zone, evaluate(logic.rules[entry.rule], without) ? "available" : "elsewhere");
			}
			result.set(check.id, byZone);
		}
		return result;
	});

	/** The hints not found yet for the slot's items, by name. */
	const itemHints = createMemo(() => {
		const result = new Map<string, TrackerHint[]>();
		for (const hint of hints())
			if (hint.receivingPlayer === seed()?.slot && hint.status !== "found")
				result.set(hint.itemName, [...(result.get(hint.itemName) ?? []), hint]);
		return result;
	});

	/**
	 * The hints of a check: the item its location holds, and where the items its own rule waits on are. Not those
	 * of the regions on the way, which most checks wait on alike: nearly every check would show them.
	 */
	const checkHints = createMemo(() => {
		const result = new Map<number, CheckHints>();
		const own = new Map<number, TrackerHint>();
		for (const hint of hints())
			if (hint.findingPlayer === seed()?.slot && hint.status !== "found") own.set(hint.location, hint);
		const wanted = itemHints();
		const logic = slotData()?.logic;
		const results = ruleResults();
		const byRule = new Map<number, TrackerHint[]>();
		for (const check of checks()) {
			const location = own.get(check.id);
			let items: TrackerHint[] = [];
			const entry = locationLogic().get(check.id);
			if (wanted.size > 0 && logic && entry && !checked().has(check.id) && !results[entry.rule]) {
				if (!byRule.has(entry.rule)) {
					const names = new Set(unmetItems(explain(logic.rules[entry.rule], counts())));
					byRule.set(
						entry.rule,
						[...names].flatMap((name) => wanted.get(name) ?? []),
					);
				}
				items = byRule.get(entry.rule)!;
			}
			if (location || items.length > 0) result.set(check.id, { location, items });
		}
		return result;
	});

	return {
		slotData,
		counts,
		level,
		reachable,
		locationLogic,
		checks,
		prerequisites,
		openedBy,
		states,
		trainerStates,
		itemHints,
		checkHints,
	};
});

export interface CheckHints {
	/** What the check's location holds. */
	location?: TrackerHint;
	/** Where the items its rule waits on are. */
	items: TrackerHint[];
}

/** The items of the requirements that aren't met. */
function unmetItems(requirements: Requirement[]): string[] {
	return requirements.flatMap((requirement) =>
		requirement.met ? [] : requirement.item ? [requirement.item] : unmetItems(requirement.children ?? []),
	);
}

export const { slotData, counts, level, checks, prerequisites, itemHints } = derived;

export const checkHints = (id: number) => derived.checkHints().get(id);

/** What opens a quest check left or a prerequisite: the quest left before it, or that there are several. */
export const openedBy = (check: Check) => derived.openedBy().get(check.id);

export const checkState = (id: number): CheckState => derived.states().get(id) ?? "unknown";

/**
 * What a prerequisite takes, met or not: its zones, the level it can be done from, and its abilities. The seed's rules
 * know nothing of it, and those of the checks it opens can wait on zones it doesn't.
 */
export function prerequisiteRequirements(check: Check): Requirement[] {
	const held = derived.counts();
	const item = (name: string, met = held.has(name)): Requirement => ({ kind: "item", text: name, item: name, met });
	return [
		...(check.zoneItems ?? []).map((zone) => item(zone)),
		...(check.doableLevel != null && check.doableLevel > 1
			? [{ ...item(LEVEL_UP, derived.level() >= check.doableLevel), text: `Level ${check.doableLevel}` }]
			: []),
		...(check.abilities ?? []).map((ability) => item(ability.name)),
	];
}

/** A check's state, at its trainer for a copy of a spell check on the maps. */
export function checkStateAt(check: Check): CheckState {
	if (check.prerequisiteOf)
		return prerequisiteRequirements(check).every((requirement) => requirement.met) ? "available" : "blocked";
	return (
		(check.trainerZone != null && derived.trainerStates().get(check.id)?.get(check.trainerZone)) ||
		checkState(check.id)
	);
}

/** The region a check sits in, for the side panel's level brackets. */
export const checkRegion = (id: number) => derived.locationLogic().get(id)?.region;

/** Why a check is out of logic. */
export function whyBlocked(id: number): Requirement[] {
	const logic = derived.slotData()?.logic;
	const reachable = derived.reachable();
	return logic && reachable ? explainLocation(logic, id, derived.counts(), reachable) : [];
}
