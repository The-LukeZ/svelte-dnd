---
"@lukez/svelte-dnd": patch
---

A zone with `dropFromOthersDisabled` no longer catches the pointer for items from other zones. When it is nested in an item of another zone of the same type, the surrounding zone now takes the item. Before, the item went back to its origin. Without a surrounding zone it still does.

A zone that gets disabled while the item is over it keeps the item until it leaves, and the item can now move within the zone. A limit such as `dropFromOthersDisabled: items.length >= 3` disables the zone that way, because the placeholder counts as an item.
