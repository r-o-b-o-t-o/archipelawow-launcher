import { For, Show, createSignal } from "solid-js";

import type { Check } from "../../tracker/checks";
import { FALLBACK_ICON } from "../../tracker/data";
import type { Requirement } from "../../tracker/logic";
import {
	type CheckState,
	checkHints,
	checkStateAt,
	counts,
	itemHints,
	openedBy,
	prerequisiteRequirements,
	whyBlocked,
} from "../../tracker/state";
import Icon from "../Icon";
import { HintBadge, itemHintText } from "./Hints";
import { stateColors, stateLabels } from "./checkStates";

const stateOrder: Record<CheckState, number> = {
	available: 0,
	levelUp: 1,
	unknown: 2,
	sequenceBreak: 3,
	elsewhere: 4,
	blocked: 5,
	checked: 6,
};

/**
 * The checks of a marker or a group, the ones in logic first and the prerequisites last; a check out of logic shows
 * why on click.
 */
export default function CheckList(props: { checks: Check[] }) {
	const sorted = () =>
		[...props.checks].sort(
			(a, b) =>
				Number(a.prerequisiteOf != null) - Number(b.prerequisiteOf != null) ||
				stateOrder[checkStateAt(a)] - stateOrder[checkStateAt(b)] ||
				a.name.localeCompare(b.name, undefined, { numeric: true }),
		);
	return (
		<ul class="flex flex-col">
			<For each={sorted()}>{(check) => <CheckRow check={check} />}</For>
		</ul>
	);
}

function CheckRow(props: { check: Check }) {
	const [open, setOpen] = createSignal(false);
	const state = () => checkStateAt(props.check);
	const outOfLogic = () => state() === "sequenceBreak" || state() === "blocked";
	return (
		<li class="border-b border-white/5 last:border-b-0">
			<button
				type="button"
				disabled={!outOfLogic()}
				onClick={() => setOpen(!open())}
				class="flex w-full items-center gap-2.5 px-3 py-1.5 text-left enabled:hover:bg-white/5"
				data-tooltip={props.check.name}
			>
				<img
					src={props.check.icon}
					alt=""
					class="size-6 shrink-0 rounded border border-black/60"
					classList={{ "opacity-50": props.check.prerequisiteOf != null }}
					onError={(e) => (e.currentTarget.src = FALLBACK_ICON)}
				/>
				<span class="min-w-0 flex-1">
					<span
						class={`block truncate text-[13px] ${state() === "checked" ? "text-zinc-500" : props.check.prerequisiteOf ? "text-zinc-400" : "text-zinc-100"}`}
					>
						{props.check.name}
					</span>
					<Show when={props.check.note}>
						<span class="block truncate text-[11px] text-zinc-500">{props.check.note}</span>
					</Show>
					<Show when={openedBy(props.check)}>
						{(text) => <span class="block truncate text-[11px] text-zinc-500">{text()}</span>}
					</Show>
				</span>
				<For each={state() === "checked" ? [] : props.check.abilities}>
					{(ability) => (
						<img
							src={ability.icon}
							alt=""
							class="size-4 shrink-0 rounded-sm border border-black/60"
							classList={{ "opacity-40 grayscale": !counts().has(ability.name) }}
							data-tooltip={`Requires ${ability.name}`}
							onError={(e) => (e.currentTarget.src = FALLBACK_ICON)}
						/>
					)}
				</For>
				<HintBadge hints={state() === "checked" ? [] : [checkHints(props.check.id)].filter((h) => h != null)} />
				<span
					class="size-2.5 shrink-0 rounded-full"
					style={{ background: stateColors[state()] }}
					data-tooltip={stateLabels[state()]}
				/>
				<Show when={outOfLogic()}>
					<Icon
						name="chevronRight"
						class={`size-3.5 shrink-0 text-zinc-500 transition-transform ${open() ? "rotate-90" : ""}`}
					/>
				</Show>
			</button>
			<Show when={open() && outOfLogic()}>
				<div class="px-3 pb-2 pl-11">
					<Requirements
						requirements={
							props.check.prerequisiteOf
								? prerequisiteRequirements(props.check)
								: whyBlocked(props.check.id)
						}
					/>
				</div>
			</Show>
		</li>
	);
}

/** A requirement tree: what must all be met, and the groups of which one is enough. */
function Requirements(props: { requirements: Requirement[] }) {
	return (
		<ul class="flex flex-col gap-0.5 text-[12px]">
			<For each={props.requirements}>
				{(requirement) => (
					<li>
						<div class={`flex items-center gap-1.5 ${requirement.met ? "text-zinc-500" : "text-zinc-200"}`}>
							<Icon
								name={requirement.met ? "circleCheck" : "circleX"}
								class={`size-3.5 shrink-0 ${requirement.met ? "text-emerald-500/70" : "text-red-400"}`}
							/>
							<span>
								{requirement.kind === "item"
									? `Requires ${requirement.text}`
									: requirement.kind === "region"
										? `To reach ${requirement.text}:`
										: `${requirement.text}:`}
							</span>
							<Show when={!requirement.met && itemHints().get(requirement.item ?? "")}>
								{(hints) => (
									<span
										class="flex shrink-0 text-gold"
										data-tooltip={hints().map(itemHintText).join("\n")}
									>
										<Icon name="lightbulb" class="size-3.5" />
									</span>
								)}
							</Show>
						</div>
						<Show when={requirement.children}>
							{(children) => (
								<div class="mt-0.5 ml-[7px] border-l border-white/10 pl-3">
									<Requirements requirements={children()} />
								</div>
							)}
						</Show>
					</li>
				)}
			</For>
		</ul>
	);
}
