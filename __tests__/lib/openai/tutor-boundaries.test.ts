/** @jest-environment node */
import { buildFileSearchTool } from "@/lib/openai/vector-store";
import { joinCounterexample } from "@/lib/openai/join-counterexample";
import { runFixture, compareFixture } from "@/lib/sql-fixture";
import { checkedHomeworkHint } from "@/lib/openai/homework-guidance";
import { openai } from "@/app/openai";
jest.mock("@/app/openai", () => ({ openai: { responses: { create: jest.fn() } } }));

it("limits student retrieval to explicitly released files for this course", () => {
  const filter = buildFileSearchTool("vs").filters;
  expect(filter).toEqual({ type: "and", filters: [
    { type: "eq", key: "course", value: process.env.MICHAEL_COURSE_ID || "sql-course" },
    { type: "eq", key: "released_to_students", value: true },
  ] });
});

it("executes the learner's query and exposes the first different customer row", async () => {
  const witness = await joinCounterexample("SELECT c.name, o.id FROM customers c INNER JOIN orders o ON c.id=o.customer_id");
  expect(witness.leftJoinRows).toContainEqual(["Amir", null]);
  expect(witness.innerJoinRows).toHaveLength(2);
  expect(witness.studentComparison?.expectedCount).toBe(3);
  expect(witness.studentComparison?.observedCount).toBe(2);
});

it("keeps duplicate counts, ignores irrelevant order, and rejects multi-statement inputs", async () => {
  const tables = [{ name: "sample", columns: ["n"], rows: [{n:1},{n:1},{n:2}] }];
  const [original, reverse, unique] = await runFixture(tables, ["SELECT n FROM sample", "SELECT n FROM sample ORDER BY n DESC", "SELECT DISTINCT n FROM sample"]);
  expect(compareFixture(original, reverse, false).firstDifference).toBeNull();
  expect(compareFixture(original, reverse, true).firstDifference).toBeTruthy();
  expect(compareFixture(original, unique, false).firstDifference).toBeTruthy();
  await expect(runFixture(tables, ["SELECT n FROM sample; SELECT n FROM sample"])).rejects.toThrow();
});

it.each(["query", "review", "incomplete"])("withholds unsafe or unverified homework drafts (%s)", async failure => {
  const create = openai.responses.create as jest.Mock;
  create.mockReset().mockResolvedValueOnce({status:"completed", output_text: failure === "query" ? "SELECT * FROM customers" : "Here is the entire solution in words."})
    .mockResolvedValueOnce({status: failure === "incomplete" ? "incomplete" : "completed", output_text: '{"allow":false}'});
  const hint = await checkedHomeworkHint("Why did my JOIN lose rows?", 0, "");
  expect(hint).toContain("no matching order");
});
