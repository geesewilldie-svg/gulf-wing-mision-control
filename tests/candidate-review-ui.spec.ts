import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import {
  createTask,
  withStore,
  snapshot,
} from "../lib/server/foundation/store";
import { fixtureRole } from "./helpers/access";
function seed(profile?: "USD" | "task duration", repair = false) {
  const old = process.env.GW_SYNC_DATA_DIR;
  process.env.GW_SYNC_DATA_DIR = process.env.GW_SYNC_TEST_ROOT!;
  try {
    const candidate = {
      summary: "Review UI fixture",
      files: [
        {
          path: "src/ui-value.ts",
          content: "export const value: number = 42;",
        },
        {
          path: "tests/ui.test.ts",
          content:
            'import test from "node:test";import assert from "node:assert/strict";import {value} from "../src/ui-value.js";test("value",()=>assert.equal(value,42));',
        },
      ],
      testNotes: "Not run",
    };
    if (profile === "USD")
      candidate.files = [
        {
          path: "src/format-currency.ts",
          content:
            'const usd=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"});export function formatCurrency(n:number){if(!Number.isFinite(n))throw new RangeError("finite");return usd.format(n)}',
        },
        {
          path: "tests/usd.test.ts",
          content:
            'import test from "node:test";import assert from "node:assert/strict";import {formatCurrency} from "../src/format-currency.js";test("USD",()=>assert.equal(formatCurrency(12),"$12.00"));',
        },
      ];
    if (profile === "task duration")
      candidate.files = [
        {
          path: "src/format-task-duration.ts",
          content:
            'export function formatTaskDuration(minutes: number) { REPAIR_DEFECT if (!Number.isInteger(minutes) || minutes < 0 || minutes > 10080) throw new RangeError("minutes"); return Math.floor(minutes / 60) + "h " + String(minutes % 60).padStart(2, "0") + "m"; }'.replace(
              "REPAIR_DEFECT",
              repair
                ? 'if (minutes === 63 || minutes === 64) return "1h 99m";'
                : "",
            ),
        },
        {
          path: "tests/duration.test.ts",
          content:
            'import test from "node:test";import assert from "node:assert/strict";import {formatTaskDuration} from "../src/format-task-duration.js";test("duration",()=>assert.equal(formatTaskDuration(60),"1h 00m"));',
        },
      ];
    const id = createTask({
      request:
        profile === "task duration"
          ? `Format task duration: ${(test.info().project.name === "mobile" ? 62 : 61) + (repair ? 2 : 0)} minutes`
          : (profile ? profile + " verification fixture " : "Review fixture ") +
            test.info().project.name,
      scope: "Personal",
      mode: "development",
    });
    // Seed a saved result directly in the disposable test database; never queue
    // a provider job or race the background coordinator for this UI fixture.
    const output = JSON.stringify({
      schemaVersion: 1,
      parentTaskId: id,
      sha256: createHash("sha256")
        .update(JSON.stringify(candidate))
        .digest("hex"),
      candidate,
    });
    withStore((db) => {
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare(
          "UPDATE tasks SET revision=3,state='waiting',output=? WHERE id=?",
        ).run(output, id);
        db.prepare("INSERT INTO skills VALUES(?,?,?,'draft')").run(
          "draft-" + id,
          id,
          "Synthetic review fixture",
        );
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    });
    return snapshot().tasks.find((t) => t.id === id)!;
  } finally {
    if (old === undefined) delete process.env.GW_SYNC_DATA_DIR;
    else process.env.GW_SYNC_DATA_DIR = old;
  }
}
test("controller reviews a saved candidate without another provider attempt", async ({
  page,
  context,
}) => {
  const task = seed();
  await fixtureRole(context);
  await page.goto("/nexus");
  await page.getByRole("button", { name: "Foundation", exact: true }).click();
  const card = page.getByRole("article", { name: "Task: " + task.request });
  await card
    .getByRole("button", { name: "Validate saved candidate", exact: true })
    .click();
  await expect(card.getByText(/checks-passed · task revision/)).toBeVisible();
  const accept = card.getByRole("button", {
    name: "Accept for isolated testing",
    exact: true,
  });
  await expect(accept).toBeDisabled();
  await card
    .getByLabel("I reviewed this exact saved artifact and report.")
    .check();
  await accept.click();
  await expect(
    card.getByText(/accepted-for-tests · task revision/),
  ).toBeVisible();
  await expect(accept).toBeDisabled();
  await expect(
    card.getByText(
      "Static validation: type check passed. Tests were not run during this check.",
      { exact: true },
    ),
  ).toBeVisible();
  const saved = await (
    await context.request.get("/api/sync/foundation")
  ).json();
  expect(saved.tasks.find((t: any) => t.id === task.id).state).toBe("waiting");
  expect(saved.skills.find((s: any) => s.taskId === task.id).status).toBe(
    "draft",
  );
  const run = card.getByRole("button", {
    name: "Run isolated tests",
    exact: true,
  });
  await expect(run).toBeDisabled();
  await card
    .getByLabel("I approve one isolated test run of this exact candidate.")
    .check();
  await run.click();
  await expect(
    card.getByText("Isolated tests: passed · 1 passed · 0 failed", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(run).toBeDisabled();
  await page.reload();
  await page.getByRole("button", { name: "Foundation", exact: true }).click();
  await expect(
    card.getByText(/accepted-for-tests · task revision/),
  ).toBeVisible();
  await expect(
    card.getByText("Isolated tests: passed · 1 passed · 0 failed", {
      exact: true,
    }),
  ).toBeVisible();
});
test("candidate operations reject display-only and cross-origin requests", async ({
  context,
}) => {
  await fixtureRole(context, "display");
  expect(
    (
      await context.request.post("/api/sync/foundation", {
        data: { op: "candidate.validate", id: "unused", revision: 3 },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await context.request.post("/api/sync/foundation", {
        data: { op: "candidate.test", reviewId: "unused" },
      })
    ).status(),
  ).toBe(403);
  for (const op of [
    "candidate.verify",
    "candidate.package.preview",
    "candidate.package.stage",
    "candidate.package.revoke",
    "utility.preview",
    "utility.activate",
    "utility.change",
    "utility.run",
    "task.duration.resume",
    "task.duration.rollback",
  ]) {
    expect(
      (
        await context.request.post("/api/sync/foundation", { data: { op } })
      ).status(),
    ).toBe(403);
  }
  expect(
    (
      await context.request.post("/api/sync/foundation/duration-repair", {
        data: {},
      })
    ).status(),
  ).toBe(403);
  await fixtureRole(context, "controller");
  expect(
    (
      await context.request.post("/api/sync/foundation", {
        headers: { origin: "https://outside.invalid" },
        data: { op: "candidate.decide" },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await context.request.post("/api/sync/foundation/duration-repair", {
        headers: { origin: "https://outside.invalid" },
        data: {},
      })
    ).status(),
  ).toBe(403);
});

for (const profile of ["USD", "task duration"] as const) {
  test(
    profile + " verifies, archives and applies a utility with owner approval",
    ({ page, context }) => verifyAndStage(page, context, profile),
  );
}

test("failed duration formatter can be corrected locally for fresh review", ({
  page,
  context,
}) => verifyAndStage(page, context, "task duration", true));

async function verifyAndStage(
  page: Page,
  context: BrowserContext,
  profile: "USD" | "task duration",
  repair = false,
) {
  const task = seed(profile, repair);
  await fixtureRole(context);
  await page.goto("/nexus");
  await page.getByRole("button", { name: "Foundation", exact: true }).click();
  const card = page.getByRole("article", { name: "Task: " + task.request });
  await card
    .getByRole("button", { name: "Validate saved candidate", exact: true })
    .click();
  await expect(card.getByText(/checks-passed · task revision/)).toBeVisible();
  await card
    .getByLabel("I reviewed this exact saved artifact and report.")
    .check();
  await card
    .getByRole("button", { name: "Accept for isolated testing", exact: true })
    .click();
  await expect(
    card.getByText(/accepted-for-tests · task revision/),
  ).toBeVisible();
  await card
    .getByLabel("I approve one isolated test run of this exact candidate.")
    .check();
  await card
    .getByRole("button", { name: "Run isolated tests", exact: true })
    .click();
  await expect(
    card.getByText("Isolated tests: passed · 1 passed · 0 failed", {
      exact: true,
    }),
  ).toBeVisible();
  if (profile === "task duration") {
    const { candidateReviews } = await (
      await context.request.get("/api/sync/foundation")
    ).json();
    const review = candidateReviews.find(
      (entry: { taskId: string }) => entry.taskId === task.id,
    );
    const stale = await context.request.post("/api/sync/foundation", {
      data: {
        op: "candidate.verify",
        reviewId: review.id,
        reviewRevision: review.revision,
        candidateHash: review.candidateHash,
        taskRevision: task.revision,
        profileId: "task-duration-v1",
        profileVersion: 0,
        confirmIndependent: true,
      },
    });
    expect(stale.status()).toBe(409);
    expect((await stale.json()).error).toContain(
      "verification profile changed",
    );
  }
  const verify = card.getByRole("button", {
    name: "Run independent verification",
    exact: true,
  });
  await expect(verify).toBeDisabled();
  await card
    .getByLabel(
      `I approve one independent ${profile} contract check of this exact candidate.`,
    )
    .check();
  await verify.click();
  await expect(
    card.getByText(
      `Independent verification: passed · ${profile === "USD" ? 15 : 14} passed · 0 failed`,
      {
        exact: true,
      },
    ),
  ).toBeVisible();
  if (profile === "task duration") {
    const details = card.getByText("Verification case results", {
      exact: true,
    });
    const durationCheck = card.getByText("day boundary: passed", {
      exact: true,
    });
    await expect(durationCheck).toBeHidden();
    await details.click();
    await expect(durationCheck).toBeVisible();
    await details.click();
  }
  await card
    .getByRole("button", { name: "Preview inactive package", exact: true })
    .click();
  const stage = card.getByRole("button", {
    name: "Stage inactive package",
    exact: true,
  });
  await expect(stage).toBeDisabled();
  await card
    .getByLabel("I approve storing this exact package as inactive.")
    .check();
  await stage.click();
  const inventory = page.getByRole("region", {
    name: "Inactive packages",
    exact: true,
  });
  const state = await (
    await context.request.get("/api/sync/foundation")
  ).json();
  expect(state.tasks.find((t: any) => t.id === task.id).state).toBe("waiting");
  expect(state.skills.find((s: any) => s.taskId === task.id).status).toBe(
    "draft",
  );
  const pkgForActivation = state.candidatePackages.find(
    (p: any) => p.taskId === task.id,
  );
  const packageCard = inventory.getByRole("article", {
    name: "Package: " + pkgForActivation.id,
    exact: true,
  });
  await expect(packageCard.getByText(/Package: inactive/)).toBeVisible();
  if (profile === "task duration") {
    expect(pkgForActivation.profileId).toBe("task-duration-v1");
    await expect(
      packageCard.getByRole("button", { name: "Preview isolated activation" }),
    ).toHaveCount(0);
    const rejected = await context.request.post("/api/sync/foundation", {
      data: {
        op: "utility.preview",
        scope: "Personal",
        packageId: pkgForActivation.id,
        packageRevision: pkgForActivation.revision,
        bindingRevision: 0,
      },
    });
    expect(rejected.status()).toBe(409);
    const result = card.getByRole("region", { name: "Task duration result" });
    const resume = result.getByRole("button", { name: "Resume duration task" });
    await expect(resume).toBeDisabled();
    const resumeData = {
      op: "task.duration.resume",
      taskId: task.id,
      taskRevision: task.revision,
      packageId: pkgForActivation.id,
      packageRevision: pkgForActivation.revision,
      policyRevision: state.policy.revision,
      confirmResume: true,
    };
    const wrongRevision = await context.request.post("/api/sync/foundation", {
      data: { ...resumeData, packageRevision: -1 },
    });
    expect(wrongRevision.status()).toBe(409);
    await result
      .getByRole("checkbox", {
        name: "I approve using this archive for this task.",
      })
      .check();
    await resume.click();
    if (repair) {
      const editorSummary = result.getByText(
        "Replace failed formatter source",
        { exact: true },
      );
      await editorSummary.click();
      const editor = result.getByRole("textbox", { name: /Formatter source/ });
      const replacement = result.getByRole("button", {
        name: "Save replacement for review",
      });
      await expect(replacement).toBeDisabled();
      const original = await editor.inputValue();
      expect(original).toContain("1h 99m");
      await editor.fill(
        original.replace(
          'if (minutes === 63 || minutes === 64) return "1h 99m";',
          "",
        ),
      );
      await result
        .getByRole("checkbox", {
          name: "I approve saving this replacement for review.",
        })
        .check();
      await replacement.click();
      await expect(
        card.getByText("Replacement saved. Validate and test it before use."),
      ).toBeVisible();
      await expect(editorSummary).toHaveCount(0);
      await expect(
        card.getByRole("button", { name: "Validate saved candidate" }),
      ).toBeEnabled();
      await expect(packageCard.getByText(/Package: inactive/)).toBeVisible();
      return;
    }
    const expected =
      test.info().project.name === "mobile" ? "1h 02m" : "1h 01m";
    await expect(
      card.getByText("Verified task duration: " + expected, { exact: true }),
    ).toBeVisible();
    await expect(card.getByText("completed", { exact: true })).toBeVisible();

    const replay = await context.request.post("/api/sync/foundation", {
      data: resumeData,
    });
    expect(replay.status()).toBe(200);
    const applied = await replay.json();
    expect(
      applied.tasks.find((entry: { id: string }) => entry.id === task.id)
        .output,
    ).toBe(task.output);
    expect(
      applied.utilityRuns.filter(
        (entry: { packageId: string }) =>
          entry.packageId === pkgForActivation.id,
      ),
    ).toHaveLength(1);
    expect(
      applied.utilityBindings.some(
        (binding: { packageId: string }) =>
          binding.packageId === pkgForActivation.id,
      ),
    ).toBe(false);

    await page.reload();
    await page.getByRole("button", { name: "Foundation", exact: true }).click();
    await expect(
      card.getByText("Verified task duration: " + expected, { exact: true }),
    ).toBeVisible();
    const rollback = result.getByRole("button", {
      name: "Roll back duration result",
    });
    await expect(rollback).toBeDisabled();
    await result
      .getByRole("checkbox", { name: "I approve rolling back this result." })
      .check();
    await rollback.click();
    await expect(card.getByText("waiting", { exact: true })).toBeVisible();
    await expect(
      card.getByText("Verified task duration: " + expected, { exact: true }),
    ).toHaveCount(0);

    const reapplied = await context.request.post("/api/sync/foundation", {
      data: { ...resumeData, taskRevision: task.revision + 2 },
    });
    expect(reapplied.status()).toBe(200);
    await page.reload();
    await page.getByRole("button", { name: "Foundation", exact: true }).click();
    await expect(
      card.getByText("Verified task duration: " + expected, { exact: true }),
    ).toBeVisible();
    await packageCard
      .getByRole("button", { name: "Revoke inactive package" })
      .click();
    await expect(packageCard.getByText(/Package: revoked/)).toBeVisible();
    await result
      .getByRole("checkbox", { name: "I approve rolling back this result." })
      .check();
    await rollback.click();
    await expect(card.getByText("waiting", { exact: true })).toBeVisible();
    await expect(resume).toHaveCount(0);
    return;
  }
  await packageCard
    .getByRole("button", { name: "Preview isolated activation", exact: true })
    .click();
  const activate = inventory.getByRole("button", {
    name: "Activate isolated USD utility",
    exact: true,
  });
  await expect(activate).toBeDisabled();
  await inventory
    .getByLabel("I approve this exact isolated activation.")
    .check();
  await activate.click();
  await expect(
    inventory.getByText(/USD tool: isolated package active/),
  ).toBeVisible();
  await expect(
    card.getByText(
      "Verified package selected for isolated utility use. Original task source is unchanged.",
      { exact: true },
    ),
  ).toBeVisible();
  await inventory.getByLabel("USD amount", { exact: true }).fill("1234.50");
  await inventory
    .getByRole("button", { name: "Format USD", exact: true })
    .click();
  await expect(
    inventory.getByText("Formatted USD: $1,234.50 · isolated package", {
      exact: true,
    }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Foundation", exact: true }).click();
  await expect(
    inventory.getByText(/USD tool: isolated package active/),
  ).toBeVisible();
  await inventory
    .getByRole("button", {
      name: "Roll back to built-in formatter",
      exact: true,
    })
    .click();
  await expect(
    inventory.getByText(/USD tool: built-in formatter/),
  ).toBeVisible();
  await inventory
    .getByRole("button", { name: "Format USD", exact: true })
    .click();
  await expect(
    inventory.getByText("Formatted USD: $12.50 · built-in formatter", {
      exact: true,
    }),
  ).toBeVisible();
  await packageCard
    .getByRole("button", { name: "Preview isolated activation", exact: true })
    .click();
  await inventory
    .getByLabel("I approve this exact isolated activation.")
    .check();
  await inventory
    .getByRole("button", { name: "Activate isolated USD utility", exact: true })
    .click();
  expect(
    (
      await context.request.post("/api/sync/foundation", {
        data: {
          op: "task.change",
          id: task.id,
          revision: task.revision,
          action: "pause",
        },
      })
    ).ok(),
  ).toBe(true);
  await page.reload();
  await page.getByRole("button", { name: "Foundation", exact: true }).click();
  const pkg = state.candidatePackages.find((p: any) => p.taskId === task.id);
  const stored = inventory.getByRole("article", {
    name: "Package: " + pkg.id,
    exact: true,
  });
  await stored
    .getByRole("button", { name: "Revoke inactive package", exact: true })
    .click();
  await expect(stored.getByText(/Package: revoked/)).toBeVisible();
  await expect(
    inventory.getByText(/USD tool: built-in formatter/),
  ).toBeVisible();
}
