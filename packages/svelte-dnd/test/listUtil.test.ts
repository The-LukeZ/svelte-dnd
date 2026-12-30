import { findWouldBeIndex } from "../src/helpers/listUtil";
import { SHADOW_ELEMENT_ATTRIBUTE_NAME } from "../src/constants";
import { findCenterOfElement } from "../src/helpers/intersection";

describe("listUtil", () => {
    describe("findWouldBeIndex", () => {
        let containerEl: HTMLElement, draggedEl: HTMLElement;
        beforeEach(() => {
            document.body.style.height = "2000px";
            document.body.style.width = "2000px";

            containerEl = document.createElement("section");
            containerEl.style.height = "500px";
            containerEl.style.width = "100px";
            containerEl.style.position = "fixed";
            containerEl.style.top = "0";
            containerEl.style.left = "0";
            document.body.appendChild(containerEl);
            function addListItem() {
                const divEl = document.createElement("div");
                divEl.style.height = "100px";
                divEl.style.width = "50px";
                containerEl.appendChild(divEl);
            }
            addListItem();
            addListItem();
            addListItem();

            draggedEl = document.createElement("div");
            draggedEl.style.height = "100px";
            draggedEl.style.width = "50px";
            draggedEl.style.position = "fixed";
            document.body.appendChild(draggedEl);
            draggedEl.style.top = "0";
            draggedEl.style.left = "0";
        });
        afterEach(() => {
            containerEl.remove();
            draggedEl.remove();
            document.body.style.height = "";
            document.body.style.width = "";
        });
        it("returns null when element is outside of containers", () => {
            draggedEl.style.top = "600px";
            draggedEl.style.left = "0";
            expect(findWouldBeIndex(findCenterOfElement(draggedEl), containerEl)).to.equal(null);
        });
        it("works correctly, not proximity based", () => {
            // its centre is at 120px, above the middle of the second item
            draggedEl.style.top = "70px";
            draggedEl.style.left = "5px";
            expect(findWouldBeIndex(findCenterOfElement(draggedEl), containerEl)).to.deep.equal({
                index: 1,
                isProximityBased: false,
            });
        });
        it("returns the trailing insertion slot when it is the closest", () => {
            draggedEl.style.top = "450px";
            draggedEl.style.left = "5px";
            expect(findWouldBeIndex(findCenterOfElement(draggedEl), containerEl)).to.deep.equal({
                index: 3,
                isProximityBased: true,
            });
        });
        // regression for #4
        it("returns the index under the point after the shadow element left the zone", () => {
            const firstChild = containerEl.children[0] as HTMLElement;
            // the shadow element sits at index 0 (top 0 to 100px)
            firstChild.setAttribute(SHADOW_ELEMENT_ATTRIBUTE_NAME, "true");
            draggedEl.style.top = "0";
            draggedEl.style.left = "5px";
            expect(findWouldBeIndex(findCenterOfElement(draggedEl), containerEl)).to.deep.equal({
                index: 0,
                isProximityBased: false,
            });
            // the shadow element leaves the zone and the item now at index 0 is taller
            firstChild.removeAttribute(SHADOW_ELEMENT_ATTRIBUTE_NAME);
            firstChild.style.height = "300px";
            // the point (120px) is above the middle of the child at index 0, below where the shadow element ended
            draggedEl.style.top = "70px";
            expect(findWouldBeIndex(findCenterOfElement(draggedEl), containerEl)).to.deep.equal({
                index: 0,
                isProximityBased: false,
            });
        });
        // regression for upstream isaacHagoel/svelte-dnd-action#310: a small shadow element among tall items stayed
        // where it was while the point moved past a whole item, because the point missed the shadow rect cached for
        // the index under it
        it("moves the shadow element next to the item under the point when the point is past the items between", () => {
            const [a, b, shadow] = Array.from(containerEl.children) as HTMLElement[];
            a.style.height = "200px";
            b.style.height = "200px";
            shadow.style.height = "50px";
            shadow.setAttribute(SHADOW_ELEMENT_ATTRIBUTE_NAME, "true");
            const at = (y: number) => findWouldBeIndex({ x: 5, y }, containerEl);
            // the shadow element at index 2 (400px to 450px): its rect there is cached
            expect(at(425)).to.deep.equal({ index: 2, isProximityBased: false });
            // the point moves up, and the shadow element is now at index 0 (0 to 50px), above a (50px to 250px) and
            // b (250px to 450px)
            containerEl.prepend(shadow);
            expect(at(25)).to.deep.equal({ index: 0, isProximityBased: false });
            // the point moves down past a, into b. It misses the rect cached for index 2, so the shadow element does
            // not move below b, but it moves below a, next to b.
            expect(at(300)).to.deep.equal({ index: 1, isProximityBased: false });
        });

        describe("compares the point with the middle of the items", () => {
            /** Renders the items, sized [width, height]. The one named "shadow" is the shadow element. */
            function build(
                sizes: [name: string, width: number, height: number][],
                style: Partial<CSSStyleDeclaration>,
            ) {
                Object.assign(containerEl.style, style);
                const els = sizes.map(([name, width, height]) => {
                    const el = document.createElement("div");
                    el.id = name;
                    el.style.width = `${width}px`;
                    el.style.height = `${height}px`;
                    el.style.flexShrink = "0";
                    if (name === "shadow") el.setAttribute(SHADOW_ELEMENT_ATTRIBUTE_NAME, "true");
                    return el;
                });
                containerEl.replaceChildren(...els);
                const shadow = els.find((el) => el.id === "shadow");
                // the index for the point, which the shadow element then moves to, as a consumer renders it
                return (x: number, y: number) => {
                    const { index } = findWouldBeIndex({ x, y }, containerEl)!;
                    if (shadow) {
                        shadow.remove();
                        containerEl.insertBefore(shadow, containerEl.children[index] ?? null);
                    }
                    return index;
                };
            }

            it("moves below a tall item at its middle, and stays there", () => {
                const at = build(
                    [
                        ["shadow", 50, 40],
                        ["tall", 50, 300],
                    ],
                    {},
                );
                // the middle of the tall item is at 190px
                expect([20, 45, 185].map((y) => at(5, y))).to.deep.equal([0, 0, 0]);
                expect([195, 195].map((y) => at(5, y))).to.deep.equal([1, 1]);
            });
            it("moves above a tall item at its middle, and stays there", () => {
                const at = build(
                    [
                        ["tall", 50, 300],
                        ["shadow", 50, 40],
                    ],
                    {},
                );
                // the middle of the tall item is at 150px
                expect([320, 295, 155].map((y) => at(5, y))).to.deep.equal([1, 1, 1]);
                expect([145, 145].map((y) => at(5, y))).to.deep.equal([0, 0]);
            });
            it("lands on the near side of a tall item when it enters the zone", () => {
                const at = build(
                    [
                        ["tall", 50, 300],
                        ["small", 50, 40],
                    ],
                    {},
                );
                expect([10, 145, 155, 295].map((y) => at(5, y))).to.deep.equal([0, 0, 1, 1]);
            });
            it("does not flicker while the point is beside the items", () => {
                const at = build(
                    [
                        ["shadow", 50, 40],
                        ["tall", 50, 300],
                    ],
                    { width: "200px" },
                );
                expect([110, 110, 185].map((y) => at(150, y))).to.deep.equal([0, 0, 0]);
                expect([195, 195].map((y) => at(150, y))).to.deep.equal([1, 1]);
            });
            it("ignores a running flip transform", () => {
                const at = build(
                    [
                        ["shadow", 50, 40],
                        ["tall", 50, 300],
                    ],
                    {},
                );
                containerEl.querySelector<HTMLElement>("#tall")!.style.transform = "translate(0px, -100px)";
                expect(at(5, 185)).to.equal(0);
                expect(at(5, 195)).to.equal(1);
            });
            it("compares along a horizontal list", () => {
                const at = build(
                    [
                        ["shadow", 40, 50],
                        ["wide", 300, 50],
                    ],
                    { display: "flex", width: "500px" },
                );
                expect([20, 45, 185].map((x) => at(x, 45))).to.deep.equal([0, 0, 0]);
                expect([195, 195].map((x) => at(x, 5))).to.deep.equal([1, 1]);
            });
            it("follows the direction of a right-to-left list", () => {
                const at = build(
                    [
                        ["shadow", 40, 50],
                        ["wide", 300, 50],
                    ],
                    {
                        display: "flex",
                        direction: "rtl",
                        width: "340px",
                    },
                );
                // the wide item is on the left (0 to 300px), the shadow element on its right
                expect([320, 295, 155].map((x) => at(x, 5))).to.deep.equal([0, 0, 0]);
                expect([145, 145].map((x) => at(x, 5))).to.deep.equal([1, 1]);
            });
            it("follows the direction of a reversed column", () => {
                const at = build(
                    [
                        ["shadow", 50, 40],
                        ["tall", 50, 300],
                    ],
                    {
                        display: "flex",
                        flexDirection: "column-reverse",
                        height: "340px",
                    },
                );
                // the tall item is on top (0 to 300px), the shadow element below it
                expect([320, 295, 155].map((y) => at(5, y))).to.deep.equal([0, 0, 0]);
                expect([145, 145].map((y) => at(5, y))).to.deep.equal([1, 1]);
            });

            const wrapped = { display: "flex", flexWrap: "wrap", alignContent: "flex-start", width: "150px" };
            it("finds the row first in wrapping rows, then compares horizontally", () => {
                const names = ["shadow", "a", "b", "c", "d", "e"];
                const at = build(
                    names.map((name) => [name, 50, 50]),
                    wrapped,
                );
                // the second row holds c, d and e. The point is in the upper half of the row, right of the middle of d.
                expect(at(80, 55)).to.equal(4);
                expect(at(80, 95), "the lower half of the same row").to.equal(4);
                // the first row holds a, b and c now
                expect(at(10, 45)).to.equal(0);
                expect(at(130, 5)).to.equal(2);
            });
            it("keeps the shadow element alone in the last row while the point is over it", () => {
                const at = build(
                    [
                        ["a", 50, 50],
                        ["b", 50, 50],
                        ["c", 50, 50],
                        ["shadow", 50, 50],
                    ],
                    wrapped,
                );
                expect([10, 40].map((x) => at(x, 75))).to.deep.equal([3, 3]);
            });
            it("finds the slot that would start a new row", () => {
                const at = build(
                    [
                        ["a", 50, 50],
                        ["b", 50, 50],
                        ["c", 50, 50],
                    ],
                    wrapped,
                );
                expect(at(10, 80)).to.equal(3);
                expect(containerEl.children.length, "leaves no element behind").to.equal(3);
            });
            describe("with an item that spans two rows", () => {
                // a is on the left of both rows, b and c in the first row, d and e in the second
                const names = ["a", "b", "c", "d", "e"];
                function buildGrid(order = names) {
                    const at = build(
                        order.map((name) => [name, 100, name === "a" ? 200 : 100]),
                        {
                            display: "grid",
                            alignContent: "start",
                            gridTemplateColumns: "repeat(3, 100px)",
                            width: "300px",
                        },
                    );
                    containerEl.querySelector<HTMLElement>("#a")!.style.gridRow = "span 2";
                    return at;
                }
                it("compares only the items of the row the point is in", () => {
                    const at = buildGrid();
                    expect(at(180, 50), "right half of b").to.equal(2);
                    expect(at(120, 50), "left half of b").to.equal(1);
                    expect(at(120, 150), "left half of d").to.equal(3);
                    expect(at(280, 150), "right half of e").to.equal(5);
                    expect(at(20, 150), "left half of a").to.equal(0);
                    expect(at(80, 150), "right half of a").to.equal(1);
                });
                it("finds the row in the gap between two items", () => {
                    const at = buildGrid();
                    containerEl.style.columnGap = "20px";
                    // the gap between d (120 to 220px) and e (240 to 340px)
                    containerEl.style.width = "340px";
                    expect(at(230, 150)).to.equal(4);
                    expect(at(230, 50)).to.equal(2);
                });
                it("stays where it is while the point does not move", () => {
                    const at = buildGrid(["a", "b", "shadow", "c", "d"]);
                    for (const [x, y] of [
                        [180, 50],
                        [120, 150],
                        [280, 50],
                        [250, 150],
                    ]) {
                        const first = at(x, y);
                        expect([at(x, y), at(x, y)], `at ${x}, ${y}`).to.deep.equal([first, first]);
                    }
                });
                it("starts a new row when the next item is below the previous one", () => {
                    const at = build(
                        [
                            ["a", 100, 200],
                            ["b", 100, 100],
                            ["c", 100, 100],
                        ],
                        {
                            display: "grid",
                            alignContent: "start",
                            gridTemplateColumns: "repeat(2, 100px)",
                            width: "200px",
                        },
                    );
                    containerEl.querySelector<HTMLElement>("#a")!.style.gridRow = "span 2";
                    expect(at(180, 50), "right half of b").to.equal(2);
                    expect(at(120, 150), "left half of c").to.equal(2);
                    expect(at(180, 150), "right half of c").to.equal(3);
                });
            });
            describe("with a child that is not rendered", () => {
                function hide(name: string) {
                    containerEl.querySelector<HTMLElement>(`#${name}`)!.style.display = "none";
                }
                const sizes = (...names: string[]): [string, number, number][] => names.map((name) => [name, 50, 50]);
                it("reaches the positions after it, and counts it in the index", () => {
                    const at = build(sizes("a", "hidden", "b", "c"), {});
                    hide("hidden");
                    // rendered: a (0 to 50px), b (50 to 100px), c (100 to 150px)
                    expect([10, 80, 120, 140].map((y) => at(5, y))).to.deep.equal([0, 3, 3, 4]);
                });
                it("does the same in wrapping rows", () => {
                    const at = build(sizes("a", "hidden", "b", "c", "d"), wrapped);
                    hide("hidden");
                    expect(at(80, 25), "right half of b").to.equal(3);
                    expect(at(40, 75), "right half of d").to.equal(5);
                });
                it("keeps the shadow element on its side of it", () => {
                    const before = build(sizes("a", "shadow", "hidden", "b"), {});
                    hide("hidden");
                    expect(before(5, 75)).to.equal(1);
                    const after = build(sizes("a", "hidden", "shadow", "b"), {});
                    hide("hidden");
                    expect(after(5, 75)).to.equal(2);
                });
                it("finds the slot that would start a new row after a hidden last child", () => {
                    const at = build(sizes("a", "b", "c", "hidden"), wrapped);
                    hide("hidden");
                    expect(at(10, 80)).to.equal(4);
                    expect(containerEl.children.length, "leaves no element behind").to.equal(4);
                });
                it("treats a zone without rendered children as empty", () => {
                    const at = build(sizes("hidden"), {});
                    hide("hidden");
                    expect(at(10, 80)).to.equal(1);
                });
            });
            it("finds the column first in wrapping columns, then compares vertically", () => {
                const at = build(
                    ["shadow", "a", "b", "c", "d"].map((name) => [name, 50, 50]),
                    {
                        display: "flex",
                        flexFlow: "column wrap",
                        alignContent: "flex-start",
                        height: "150px",
                        width: "200px",
                    },
                );
                // the second column holds c and d
                expect(at(75, 20)).to.equal(2);
                expect(at(75, 80)).to.equal(4);
            });
            it("treats items aligned to different sides as one column", () => {
                const at = build(
                    [
                        ["shadow", 50, 40],
                        ["left", 50, 100],
                        ["right", 50, 300],
                    ],
                    { width: "200px" },
                );
                containerEl.querySelector<HTMLElement>("#right")!.style.marginLeft = "150px";
                // the middle of the right item is at 290px
                expect(at(10, 285)).to.equal(1);
                expect(at(10, 295)).to.equal(2);
            });
        });
    });
});
