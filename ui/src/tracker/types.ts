// The slot data the apworld sends (fill_slot_data in its world.py), and the data the extractor writes to
// public/tracker (archipelawow-data-extractor's TrackerExtractorService). Both shapes are shared with those
// repositories: change them together.

/**
 * A resolved rule of Archipelago's rule builder, as the apworld's logic_export.py serializes it. That file only
 * lets these through (TRACKER_RULES): a new one goes in both.
 */
export type Rule =
	| { rule: "True_" }
	| { rule: "False_" }
	| { rule: "Has"; item_name: string; count: number }
	| { rule: "HasAll"; item_names: string[] }
	| { rule: "HasAny"; item_names: string[] }
	| { rule: "HasAllCounts"; item_counts: [string, number][] }
	| { rule: "HasAnyCount"; item_counts: [string, number][] }
	| { rule: "And"; children: Rule[] }
	| { rule: "Or"; children: Rule[] };

export interface Logic {
	/** Rules referenced by index from the rest. */
	rules: Rule[];
	regions: string[];
	origin: number;
	/** From region, to region, rule. */
	entrances: [number, number, number][];
	/** Location id, region, rule. */
	locations: [number, number, number][];
	goal: number;
}

/** A game id and the location id of its check. */
type LocationPairs = [number, number][];

export interface SlotData {
	options: {
		character_race: number;
		character_class: number;
		/** 0 Normal, 1 Shuffle Level-Ups, 2 Progressive Level Cap. Missing from seeds generated before the apworld sent it. */
		randomize_level_ups?: number;
	};
	locations: {
		achievements: LocationPairs;
		bosses: LocationPairs;
		/** By Achievement_Criteria.dbc id. Missing from seeds generated before the apworld had exploration checks. */
		explorations?: LocationPairs;
		flightpaths: LocationPairs;
		/** By creature entry. Missing from seeds generated before the apworld had faction leader checks. */
		leaders?: LocationPairs;
		levels: LocationPairs;
		quests: LocationPairs;
		/** By the level the item's tier goes on sale at. Missing from seeds generated before the apworld had the Stone Shop. */
		shop?: LocationPairs;
		/** SkillLine.dbc id, skill value, location id. Missing from seeds generated before the apworld had skill checks. */
		skills?: [number, number, number][];
		spells: LocationPairs;
	};
	items: {
		/** The Level Up item, or the Progressive Level Cap item when options.randomize_level_ups is 2. */
		levels: number;
		/** Item, WoW item id. */
		items: [number, number][];
		/** Item, category, quality. */
		gear: [number, number, number][];
		/** Item, zone id, icon, then what the server needs. */
		zones: [number, number, string, ...unknown[]][];
		/** The Gold Pouch item. */
		money: number;
		/** Item, track, steps, levels. */
		progressive: [number, number, number[], number[]][];
		/** Item, spell id, required level, taught spells. */
		spells: [number, number, number, number[]][];
		/** The items unlocking Archipelago Stone menus. Missing from seeds generated before the apworld had them. */
		stone?: { teleport_to_friend: number };
		/**
		 * The heirlooms of a kind, each with the WoW item it becomes for a melee and for a caster character, and the
		 * weapon with how many slots it fills and the weapons to fill them from. Missing from seeds generated before the
		 * apworld sent heirlooms by kind.
		 */
		heirlooms?: {
			shoulders: [number, number, number];
			chest: [number, number, number];
			trinket: [number, number, number];
			weapon: [number, number, number[]];
		};
		/**
		 * The Random World Buff item, and the spells it draws from for a melee and for a caster character. Missing from
		 * seeds generated before the apworld had world buffs.
		 */
		world_buffs?: [number, number[], number[]];
		/**
		 * The trap items, by the key the module knows each one by. Missing from seeds generated before the apworld had
		 * traps.
		 */
		traps?: Record<string, number>;
	};
	/** The id of the achievement the goal is named after. */
	goal: number;
	maxlevel: number;
	/** Missing from seeds generated before the apworld exported its rules. */
	logic?: Logic;
}

/** A spot on a map: its id, and where from 0 to 1, with the side its quest giver talks to (1 Alliance, 2 Horde). */
export type Position = [number, number, number, number?];

export interface MapInfo {
	id: number;
	name: string;
	kind: "cosmic" | "world" | "continent" | "zone" | "city";
	parent?: number;
	image: string;
	continent?: number;
	/** Left, right, top, bottom, in world coordinates on the continent. */
	bounds?: [number, number, number, number];
	center?: [number, number];
	/** Drawn as the game does: "add" adds its colour onto the map, "blend" draws it over the map. */
	highlight?: { image: string; blend: "add" | "blend"; rect: [number, number, number, number] };
	hit?: [number, number, number, number];
	/** A continent's zones, as the game tells which is under the pointer: their ids row by row, 0 for none. */
	zones?: { rect: [number, number, number, number]; columns: number; cells: number[] };
}

export interface TrackerData {
	maps: MapInfo[];
	/**
	 * `doableLevel`: the level the quest and the quests before it can be done from in-game. `requiredSpells`: the class
	 * abilities the quest and the quests before it take, by spell id, as keyed in `spells`. `requiresAll` and
	 * `requiresAny`: the quests before it that are all needed, and those of which one is enough.
	 * A quest those list has its title as `name`, the races and classes that can take it as masks (bit id - 1), every
	 * one when missing, and the zones archipelawow asks for it, by AreaTable.dbc id, as `zones`.
	 */
	quests: Record<
		string,
		{
			givers?: Position[];
			atEnder?: boolean;
			map?: number;
			doableLevel: number;
			requiredSpells?: number[];
			requiresAll?: number[];
			requiresAny?: number[];
			name?: string;
			races?: number;
			classes?: number;
			zones?: number[];
		}
	>;
	flightpaths: Record<string, { position: Position }>;
	/** By creature entry: where the faction leader stands, and the icon of the achievement for killing them. */
	leaders: Record<string, { position: Position; icon?: string }>;
	/**
	 * By Map.dbc id. `minLevel`: the level the Dungeon Finder lets a character in from, the lowest of its wings', for the
	 * dungeons it lists.
	 */
	dungeons: Record<string, { entrances: Position[]; encounters: number[]; minLevel?: number }>;
	/** By Achievement_Criteria.dbc id: the middle of the subzone, and its achievement's icon. */
	explorations: Record<string, { position: Position; icon?: string }>;
	/**
	 * By spell id. `trainers`: where the weapon masters and mount trainers selling it stand, each with the zone the
	 * apworld asks for and the races it teaches as a mask, every race when missing.
	 */
	spells: Record<string, { icon?: string; trainers?: { position: Position; zone: number; races?: number }[] }>;
	/** By SkillLine.dbc id. */
	skills: Record<string, { name: string; icon?: string }>;
	achievements: Record<string, { name: string; icon?: string; map?: number }>;
	items: Record<string, { icon: string }>;
	/** A race's side is 1 for the Alliance, 2 for the Horde, as a quest giver's. */
	characters: { races: Record<string, { name: string; side: number }>; classes: Record<string, string> };
}
