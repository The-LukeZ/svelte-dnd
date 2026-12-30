---
"@lukez/svelte-dnd": patch
---

A `<button>` works as a `dragHandle`. Before, the keyboard could not start a drag from it, and the pointer only could from an element inside it, such as an icon, not from the button itself. Other buttons, links and form controls inside an item still keep their clicks and keys.
