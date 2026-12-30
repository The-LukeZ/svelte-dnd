---
"@lukez/svelte-dnd": patch
---

A zone with `dropFromOthersDisabled` no longer catches the pointer for items from other zones. When it is nested in an item of another zone of the same type, the surrounding zone now takes the item. Before, the item went back to its origin. Without a surrounding zone it still does. The option is read throughout the drag, so a zone that gets disabled while it holds the item hands it over, even if the pointer does not move.
