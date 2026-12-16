import type { SlotSequence } from "./plan-source";

export interface StarterSlot {
  name: string;
  category: string;
  width: number;
  height: number;
  sequence: SlotSequence;
}

export interface StarterSet {
  id: "brick-breaker" | "platformer" | "rpg" | "idle" | "blank";
  label: string;
  blurb: string;
  slots: StarterSlot[];
}

const brick: StarterSlot[] = [
  slot("paddle", "Item", 16, 8),
  slot("ball", "Item", 8, 8),
  slot("power_multiball", "Item", 16, 8),
  slot("power_slow", "Item", 16, 8),
  slot("power_laser", "Item", 16, 8),
  slot("coin", "Item", 8, 8),
  slot("brick_basic", "Tile", 16, 8),
  slot("brick_gold", "Tile", 16, 8),
  slot("brick_hard", "Tile", 16, 8),
  slot("brick_pink", "Tile", 16, 8),
  slot("wall", "Tile", 16, 16),
  slot("brick_break", "Effect", 16, 16),
  slot("combo_pop", "Effect", 32, 16),
  slot("particle", "Effect", 8, 8),
  slot("btn_play", "UI", 16, 10),
  slot("icon_coin", "UI", 8, 8),
  slot("rank_badge", "UI", 16, 16),
  slot("life", "UI", 8, 8),
];

export const STARTER_SETS: StarterSet[] = [
  { id: "brick-breaker", label: "Brick breaker", blurb: "paddle, ball, bricks, power-ups, UI", slots: brick },
  {
    id: "platformer",
    label: "Platformer",
    blurb: "player, enemies, tiles, pickups",
    slots: [
      slot("player", "Character", 16, 16, "state"),
      slot("enemy", "Character", 16, 16, "animation"),
      slot("coin", "Item", 8, 8, "animation"),
      slot("ground", "Tile", 16, 16),
      slot("crate", "Tile", 16, 16),
      slot("spike", "Tile", 16, 16),
      slot("flag", "Item", 16, 16),
      slot("heart", "UI", 8, 8),
    ],
  },
  {
    id: "rpg",
    label: "Top-down RPG",
    blurb: "hero, NPCs, terrain, items",
    slots: [
      slot("hero", "Character", 16, 16, "state"),
      slot("npc", "Character", 16, 16),
      slot("slime", "Character", 16, 16, "animation"),
      slot("chest", "Item", 16, 16, "state"),
      slot("floor", "Tile", 16, 16),
      slot("wall", "Tile", 16, 16),
      slot("door", "Tile", 16, 16, "state"),
      slot("sword", "Item", 16, 16),
    ],
  },
  {
    id: "idle",
    label: "Idle defense",
    blurb: "castle, heroes, enemies, loot",
    slots: [
      slot("castle", "Tile", 32, 32),
      slot("hero", "Character", 16, 16, "state"),
      slot("enemy", "Character", 16, 16, "animation"),
      slot("loot", "Item", 8, 8),
    ],
  },
  { id: "blank", label: "Blank", blurb: "add slots yourself", slots: [] },
];

function slot(name: string, category: string, width: number, height: number, sequence: SlotSequence = "still"): StarterSlot {
  return { name, category, width, height, sequence };
}
