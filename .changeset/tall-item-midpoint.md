---
"@lukez/svelte-dnd": patch
---

A pointer drag moves the placeholder past an item once the detection point crosses the item's middle, in both directions. Before, the placeholder jumped past a tall item as soon as the point touched its edge, and stayed there until the point had crossed almost the whole item on the way back. Lists that wrap into rows compare the row first, then the middles within it. This also applies when an item enters a zone: over the second half of an item, it now lands after that item instead of before it.

Moves smaller than 10px are no longer ignored, and an item that enters a zone is no longer stuck when it moves on to the index it had in the zone before.

An item that changes size to match its new zone no longer jumps back and forth between two zones while the pointer stays still.
