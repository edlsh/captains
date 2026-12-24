import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { ConfirmDialogHost } from "../ConfirmDialogHost";
import { CaptainDialog } from "./CaptainDialog";

it("keeps a captain's edited routine until a preset change is confirmed", async () => {
  await using _screen = await render(
    <>
      <ConfirmDialogHost />
      <CaptainDialog
        captain={null}
        promote={null}
        section={null}
        sections={[]}
        tileCount={0}
        initialEnvironmentId={null}
        onClose={() => {}}
        onCreated={() => {}}
      />
    </>,
  );

  const reviewer = page.getByRole("button", { name: "Reviewer" });
  const other = page.getByRole("button", { name: "Bug fixer" });
  const prompt = page.getByRole("textbox", { name: "What to do on each run" });
  const draft = "Review only changes to the billing service.";
  await reviewer.click();
  await prompt.fill(draft);
  await reviewer.click();
  await expect.element(prompt).toHaveValue(draft);

  const confirmation = page.getByRole("alertdialog");
  await other.click();
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect.element(prompt).toHaveValue(draft);

  await other.click();
  await confirmation.getByRole("button", { name: "Confirm" }).click();
  await expect.element(prompt).not.toBeInTheDocument();
  await expect.element(other).toHaveAttribute("aria-pressed", "true");
});
