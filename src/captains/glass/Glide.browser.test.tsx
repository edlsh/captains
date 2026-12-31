import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../../test/render";
import { Glide } from "./Glide";
import glassCss from "./glass.css?inline";

it("slides text that doesn't fit to its end on hover, then back, and moves nothing else", async () => {
  await using _screen = await render(
    <>
      <style>{glassCss}</style>
      {["This title is much too long for the room it gets", "Short"].map((title) => (
        <div key={title} data-glide-host="" style={{ display: "flex", width: 160 }}>
          <Glide testId="title">{title}</Glide>
          <span>2m</span>
        </div>
      ))}
    </>,
  );
  const [long, short] = page.getByTestId("title").elements() as [HTMLElement, HTMLElement];
  const width = long.clientWidth;
  const end = long.scrollWidth - width;
  expect(end).toBeGreaterThan(50);
  expect(short.scrollWidth).toBe(short.clientWidth);

  await userEvent.hover(long);
  await expect.poll(() => long.scrollLeft, { timeout: 14_000 }).toBeGreaterThanOrEqual(end - 1);
  expect(long.clientWidth).toBe(width);

  await userEvent.hover(short);
  await expect.poll(() => long.scrollLeft).toBe(0);
});

it("follows a sideways swipe on the row and leaves an up and down scroll alone", async () => {
  await using _screen = await render(
    <>
      <style>{glassCss}</style>
      <div data-glide-host="" style={{ display: "flex", width: 160 }}>
        <Glide testId="title">This title is much too long for the room it gets</Glide>
        <span>2m</span>
      </div>
    </>,
  );
  const title = page.getByTestId("title").element() as HTMLElement;
  const swipe = (delta: WheelEventInit) => {
    const event = new WheelEvent("wheel", { ...delta, bubbles: true, cancelable: true });
    title.dispatchEvent(event);
    return event.defaultPrevented;
  };
  await userEvent.hover(title);
  expect(swipe({ deltaX: 2, deltaY: 40 })).toBe(false);
  expect(title.scrollLeft).toBe(0);
  expect(swipe({ deltaX: 40, deltaY: 2 })).toBe(true);
  expect(title.scrollLeft).toBe(40);
});
