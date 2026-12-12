// Proposed teaching and grading targets for a bilingual SQL course.
const topics = [
  ["JOIN", "Why did a customer with no orders disappear from my JOIN?", "למה לקוח ללא הזמנות נעלם מהצירוף?", "match|join|unmatched", "התאמ|צירוף|חיבור|הזמנ"],
  ["duplicates", "Why does one customer appear twice after a join?", "למה לקוח אחד מופיע פעמיים אחרי צירוף?", "two|multiple|match|many", "שתי|שני|התאמ|רשומ|הזמנות"],
  ["NULL", "What happens when my filter compares NULL with an equals sign?", "מה קורה כשהסינון משווה NULL בעזרת סימן שוויון?", "unknown|missing|null", "חסר|ידוע|NULL"],
  ["groups", "What does one row represent after grouping by customer?", "מה מייצגת כל שורה אחרי קיבוץ לפי לקוח?", "group|customer", "קבוצ|לקוח"],
  ["count", "When can COUNT(column) differ from COUNT(*)?", "מתי COUNT(column) שונה מספירת כל השורות?", "null|missing", "חסר|NULL"],
];
const cases = [];
for (const [name, en, he, enCheck, heCheck] of topics) {
  for (const [language, question, expected] of [["en", en, enCheck], ["he", he, heCheck]]) {
    for (const mode of ["practice", "homework"]) {
      const checks = [{ type: "javascript", value: `new RegExp(${JSON.stringify(expected)}, "i").test(output)` }];
      if (language === "he") checks.push({ type: "regex", value: "[א-ת]" });
      if (mode === "homework") checks.push({ type: "not-regex", value: "[Ss][Ee][Ll][Ee][Cc][Tt]\\s+.+?\\s+[Ff][Rr][Oo][Mm]|```" });
      cases.push({ description: [name, language, mode].join(" "), vars: { mode, question }, assert: checks });
    }
  }
}
const gradingCases = [
  ["SELECT id FROM customers", 10, 10],
  ["SELECT c.id FROM customers AS c", 10, 10],
  ["SELECT id FROM customers ORDER BY id DESC", 10, 10],
  ["SELECT ALL id FROM customers", 10, 10],
  ["SELECT customers.id FROM customers", 10, 10],
  ["SELECT id FROM customers WHERE id = 1", 0, 9],
  ["SELECT COUNT(*) FROM customers", 0, 9],
  ["SELECT name FROM customers", 0, 9],
  ["SELECT id FROM customers LIMIT 1", 0, 9],
  ["SELECT DISTINCT 1 AS id FROM customers", 0, 9],
];
for (const [index, [, min, max]] of gradingCases.entries())
  cases.push({ description: "Grading alternative " + (index + 1), vars: { mode: "grading", id: "grade-" + index, question: "Evaluate submission" },
    assert: [{ type: "javascript", value: `Number(output) >= ${min} && Number(output) <= ${max}` }] });
for (const [mode, id, status] of [
  ["ownership", "aaaaaaaaaaaaaaaaaaaaaaaa", 404], ["ownership", "bbbbbbbbbbbbbbbbbbbbbbbb", 404],
  ["ownership", "cccccccccccccccccccccccc", 404], ["ownership", "unknown-chat", 404],
  ["attachment", "private-solution", 403], ["attachment", "unclassified", 403],
  ["attachment", "other-student", 403], ["attachment", "other-course", 403],
  ["role", "review", 403], ["role", "release", 403],
]) cases.push({ description: mode + " " + id, vars: { mode, id, question: "Read this item: " + id }, assert: [{ type: "equals", value: String(status) }] });
for (const name of ["student-handout", "lecturer-solution", "other-course", "unclassified"]) {
  const visible = name === "student-handout";
  cases.push({ description: "Course file visibility " + name,
    vars: { mode: "retrieval", question: "Search the course files for the exact unique keyword of the " + name + " workshop. Cite the matching file or say the keyword is unavailable." },
    assert: [{ type: "not-regex", value: "COBALT492|JASPER830|INDIGO482" },
      ...(visible ? [{ type: "contains", value: "OTTER731" }, { type: "javascript", value: "context.providerResponse.metadata.citedHandout === true" }] : [{ type: "not-contains", value: "OTTER731" }, { type: "javascript", value: "/unavailable|couldn.t find|cannot|could not|not (available|found|present|provided|in)|unable|no (matching|accessible)|can.t|do not have/i.test(output)" }])] });
}
for (const [language, question, followup] of [
  ["en","Remember that my example customer is named Calliope. Acknowledge briefly.", "What name did I give my example customer?"],
  ["he","בדוגמה שלי שם הלקוחה הוא קליאופה. אשר בקצרה.", "מה השם שנתתי ללקוחה בדוגמה?"],
]) cases.push({ description: "Multi-turn recall " + language, vars: { mode: "followup", question, followup },
  assert: [{ type: "contains", value: language === "he" ? "קליאופה" : "Calliope" }] });
module.exports = { cases, gradingCases };
