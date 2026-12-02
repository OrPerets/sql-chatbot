import type { AIGradingInput } from "../../lib/ai-grading";
import { enrichHomeworkOneGradingInput } from "../../lib/homework-one-grading";
import { homeworkOneSqlEvidence } from "../../lib/homework-one-sql-evidence";

const setId = "6af5ba685ee3b6532e362b4e";
const questionIds = [
  "6af5bb505ee3b6532e362b4f", "6af5bb515ee3b6532e362b51", "6af5bb515ee3b6532e362b53",
  "6af5e25bbb0398fa8bb350bd", "6af5e29d5d3808b8c04dafea", "6af5e39e5d3808b8c04dafec",
  "6af5e4135d3808b8c04dafee", "6af5e4385d3808b8c04daff0", "6af5e45d5d3808b8c04daff2",
  "6af5e496bb0398fa8bb350bf",
];

function input(number: number, referenceSql?: string): AIGradingInput {
  return {
    questionId: questionIds[number - 1],
    questionPrompt: `שאלה ${number}`,
    questionInstructions: "הנוסח האישי שניתן לסטודנט",
    referenceSql,
    studentSql: "SELECT 1",
    studentResults: undefined,
    expectedSchema: [],
    maxPoints: 10,
    rubricCriteria: [
      { id: "correct", weight: 80, label: "correctness", description: "נכונות השאילתא והתוצאה" },
      { id: "readable", weight: 20, label: "style", description: "קריאות ושימוש נכון בפונקציות" },
    ],
  };
}

describe("November 2026 Homework 1 grading", () => {
  it("requires an identified question from the November set and accepts the app id alias", () => {
    const q = input(3);
    expect(enrichHomeworkOneGradingInput("69aabdaaafa3dcd3648446cc", q)).toBe(q);
    const unknown = { ...q, questionId: "another-question" };
    expect(enrichHomeworkOneGradingInput(setId, unknown)).toBe(unknown);
    expect(enrichHomeworkOneGradingInput("6af5ba685ee3b6532e362b4d", q))
      .toEqual(enrichHomeworkOneGradingInput(setId, q));
  });

  it.each(questionIds.map((_, index) => index + 1))("assigns 8 correctness points and preserves the two stored criteria for Q%i", n => {
    const original = input(n);
    const reviewed = enrichHomeworkOneGradingInput(setId, original);
    const weights = Array.from(reviewed.questionInstructions.matchAll(/^- ([\d.]+) נק׳/gm), match => Number(match[1]));
    expect(weights.reduce((sum, points) => sum + points, 0)).toBe(8);
    expect(reviewed.gradingProfile).toBe("sql-correctness-readability");
    expect(reviewed.rubricCriteria).toEqual(original.rubricCriteria);
    expect(reviewed.questionInstructions).toContain(original.questionInstructions);
    expect(reviewed.studentSql).toBe(original.studentSql);
  });

  it("rejects unresolved personal variables in instructions and references", () => {
    const q = { ...input(1), questionInstructions: "בין {{start_year}} ל-2004" };
    expect(() => enrichHomeworkOneGradingInput(setId, q)).toThrow("rendered");
    expect(() => enrichHomeworkOneGradingInput(setId, input(5, "salary >= {{ min_salary }}"))).toThrow("rendered");
  });

  it("repairs Q1's salary operator and uses the numeric year, keeping all four rendered bounds", () => {
    const ref = "SELECT YEAR(birth_date) AS birth_year FROM employees WHERE YEAR(birth_date) > 1991 AND YEAR(birth_date) < 2000 AND salary >= 5500 AND salary =< 11000;";
    expect(enrichHomeworkOneGradingInput(setId, input(1, ref)).referenceSql).toBe(
      "SELECT birth_date AS birth_year FROM employees WHERE birth_date > 1991 AND birth_date < 2000 AND salary >= 5500 AND salary <= 11000;",
    );
  });

  it("evaluates Q2 and Q6 using the academic year's age at the available precision", () => {
    const q2 = "SELECT last_name FROM employees WHERE TIMESTAMPDIFF(YEAR, birth_date, CURDATE()) < 25 AND (salary / 3.55) > 1500;";
    const q6 = "SELECT TIMESTAMPDIFF(YEAR, e.birth_date, CURDATE()) AS age FROM employees e ORDER BY age DESC, e.hire_date ASC;";
    expect(enrichHomeworkOneGradingInput(setId, input(2, q2)).referenceSql).toContain("(2026 - birth_date) < 25 AND (salary / 3.55) > 1500");
    expect(enrichHomeworkOneGradingInput(setId, input(6, q6)).referenceSql).toContain("(2026 - e.birth_date) AS age FROM employees e ORDER BY age DESC, e.hire_date ASC");
  });

  it.each([
    [29, 1997, 1998],
    [35, 1991, 1992],
  ])("accepts both equivalent birth-year cutoffs for a Q2 age limit of %i", (maxAge, cutoff, firstIncludedYear) => {
    const q = input(2, `WHERE TIMESTAMPDIFF(YEAR, birth_date, CURDATE()) < ${maxAge}`);
    // Exercise both the Hebrew prompt and the rendered reference as sources.
    if (maxAge === 29) {
      q.referenceSql = undefined;
      q.questionInstructions = `העובדים אשר גילם פחות מ-${maxAge} ומשכורתם גדולה מ-1500 אירו`;
    }
    const guide = enrichHomeworkOneGradingInput(setId, q).questionInstructions;
    expect(guide).toContain(`Birth_date > ${cutoff}`);
    expect(guide).toContain(`Birth_date >= ${firstIncludedYear}`);
    expect(guide).toContain("מלוא ארבע נקודות הגיל");
  });

  it("repairs Q4's duplicate WHERE and unsupported REPEAT without changing the assigned letters", () => {
    const q4 = "SELECT e.employee_id FROM employees e, departments d, locations l WHERE e.department_id = d.department_id AND d.location_id = l.location_id AND\nWHERE l.city LIKE REPEAT('_', 7) AND l.country LIKE '%a%' AND l.country NOT LIKE '%e%' ORDER BY e.employee_id DESC;";
    expect(enrichHomeworkOneGradingInput(setId, input(4, q4)).referenceSql).toBe(
      "SELECT e.employee_id FROM employees e, departments d, locations l WHERE e.department_id = d.department_id AND d.location_id = l.location_id AND LENGTH(l.city) = 7 AND l.country LIKE '%a%' AND l.country NOT LIKE '%e%' ORDER BY e.employee_id DESC;",
    );
  });

  it("accepts both Q7 interpretations and gives Q9 the employee projection even for a valid empty result", () => {
    const q7 = enrichHomeworkOneGradingInput(setId, input(7));
    expect(q7.questionInstructions).toContain("(min_salary + max_salary) / 2");
    expect(q7.questionInstructions).toContain("AVG(Salary)");
    const q9 = enrichHomeworkOneGradingInput(setId, input(9));
    expect(q9.questionInstructions).toContain("פלט ריק נכון");
    expect(q9.expectedSchema.map(({ column }) => column)).toEqual(
      ["Employee_id", "First_name", "Last_name", "Birth_date", "Hire_date", "Job_id", "Salary", "Department_id"],
    );
  });

  it("recognizes the runner's case-insensitive LIKE and case-sensitive text equality", () => {
    const alasql = require("../../lib/alasql-server.cjs");
    expect(alasql("SELECT 'Finance' LIKE '%f%' AS included, 'Finance' NOT LIKE '%F%' AS excluded, 'Tokyo' = 'tokyo' AS different, 'Tokyo' = 'Tokyo' AS identical")[0])
      .toEqual({ included: true, excluded: false, different: false, identical: true });
    expect(enrichHomeworkOneGradingInput(setId, input(5)).questionInstructions).toContain("גם ללא UPPER או LOWER");
    expect(enrichHomeworkOneGradingInput(setId, input(8)).questionInstructions).toContain("city = 'Tokyo'");
  });
});

describe("evidence for November homework SQL", () => {
  function evidence(n: number, sql: string, reference?: string): string[] {
    return homeworkOneSqlEvidence({ ...input(n), studentSql: sql }, reference);
  }

  it.each([4, 5, 6, 8])("reads the outer ORDER BY from parsed SQL for Q%i", n => {
    const facts = evidence(n, "SELECT Employee_id, 'ORDER BY Salary' AS note FROM Employees /* ORDER BY Hire_date */");
    expect(facts.join(" ")).toContain("אין ORDER BY");
  });

  it("accepts aliased or positional sorting, equivalent numeric years, and multiple join styles", () => {
    expect(evidence(6, "SELECT employee_id, (2026 - birth_date) AS years FROM Employees ORDER BY 2 DESC, hire_date")).toEqual([]);
    expect(evidence(6, "SELECT e.employee_id, YEAR(NOW()) - e.Birth_date AS years FROM Employees e JOIN Departments d ON e.Department_id=d.Department_id ORDER BY years DESC, hire_date ASC")).toEqual([]);
    expect(evidence(6, "SELECT e.employee_id, 2026-e.Birth_date AS years FROM Employees e, Departments d ORDER BY birth_date ASC, hire_date ASC")).toEqual([]);
    expect(evidence(8, "SELECT Salary AS pay, hire_date AS hired FROM Employees ORDER BY pay, hired DESC")).toEqual([]);
    expect(evidence(8, "SELECT salary, hire_date FROM Employees ORDER BY 1, 2 DESC")).toEqual([]);
    expect(evidence(5, "SELECT Salary AS [wage] FROM Employees ORDER BY [wage]")).toEqual([]);
  });

  it("flags only the absent or incorrect sort component when the other is correct", () => {
    expect(evidence(8, "SELECT * FROM Employees ORDER BY Salary")).toEqual([expect.stringContaining("חסר מיון המשנה")]);
    expect(evidence(8, "SELECT * FROM Employees ORDER BY Salary, Hire_date")).toEqual([expect.stringContaining("נדרש DESC")]);
    expect(evidence(6, "SELECT * FROM Employees ORDER BY Birth_date DESC, Hire_date")).toEqual([expect.stringContaining("רכיב המיון הראשי")]);
    expect(evidence(5, "SELECT * FROM Employees ORDER BY Employee_id")).toEqual([expect.stringContaining("רכיב המיון הראשי")]);
  });

  it("skips nested, compound and ambiguous sort expressions instead of attributing an inner table or order", () => {
    expect(evidence(8, "SELECT n.salary FROM (SELECT e.salary FROM Employees e ORDER BY e.salary) n")).toEqual([]);
    expect(evidence(8, "SELECT e.salary FROM Employees e JOIN (SELECT job_id FROM Jobs) j ON e.job_id=j.job_id")).toEqual([]);
    expect(evidence(8, "SELECT salary FROM Employees UNION ALL SELECT min_salary FROM Jobs")).toEqual([]);
    expect(evidence(8, "SELECT salary FROM Employees ORDER BY salary*1000 - employee_id")).toEqual([]);
    expect(evidence(5, "SELECT * FROM Employees ORDER BY 2")).toEqual([]);
  });

  it("distinguishes actual projections from salary in filters, quoted text, and scoped wildcards", () => {
    expect(evidence(5, "SELECT e.employee_id, e.job_id, d.department_name FROM Employees e, Departments d WHERE salary > 8000 ORDER BY salary")).toEqual([expect.stringContaining("Salary חסרה")]);
    expect(evidence(5, "SELECT employee_id, job_id, department_name, salary FROM Employees, Departments ORDER BY salary")).toEqual([]);
    expect(evidence(9, "SELECT * FROM Employees e JOIN Jobs j ON e.job_id=j.job_id")).toEqual([expect.stringContaining("SELECT *")]);
    expect(evidence(9, "SELECT e.* FROM Employees e, Jobs j WHERE j.job_id=e.job_id /* SELECT * */")).toEqual([]);
    expect(evidence(9, "SELECT * FROM Employees e WHERE EXISTS (SELECT * FROM Jobs j WHERE j.job_id=e.job_id)")).toEqual([]);
  });

  it("distinguishes unknown qualifiers and direct equality from LIKE, normalized expressions and OR branches", () => {
    const base = " FROM Employees e, Locations l, Jobs j ";
    const tail = " ORDER BY e.salary, e.hire_date DESC";
    expect(evidence(8, "SELECT f.job_title" + base + "WHERE l.city='TOKYO'" + tail)).toEqual([expect.stringContaining("f"), expect.stringContaining("'TOKYO'")]);
    expect(evidence(8, "SELECT j.job_title" + base + "WHERE 'tokyo'=l.city" + tail)).toEqual([expect.stringContaining("'tokyo'")]);
    for (const predicate of ["l.city = 'Tokyo'", "UPPER(l.city) = 'TOKYO'", "l.city LIKE 'TOKYO'", "l.city='TOKYO' OR l.city='Tokyo'", "NOT (l.city='TOKYO')", "j.job_title = 'TOKYO'"]) {
      expect(evidence(8, "SELECT j.job_title" + base + "WHERE " + predicate + tail)).toEqual([]);
    }
  });

  it.each([[1991, 1993, "Birth_date = 1992"], [1992, 1993, "אין שנה שלמה"]])("reports exact integer-year boundary semantics for %i–%i", (lo, hi, expected) => {
    expect(evidence(1, "SELECT * FROM Employees", `WHERE birth_date > ${lo} AND birth_date < ${hi}`)).toEqual([expect.stringContaining(expected)]);
  });

  it("identifies only the specific currency, repeated-letter and alternate salary calculations", () => {
    const salaryReference = "WHERE (salary / 3.55) > 2100";
    expect(evidence(2, "SELECT * FROM Employees WHERE salary>7455", salaryReference)).toEqual([expect.stringContaining("7455")]);
    expect(evidence(2, "SELECT * FROM Employees WHERE salary>=7455", salaryReference)).toEqual([]);
    expect(evidence(4, "SELECT employee_id FROM Employees ORDER BY employee_id DESC", "LOWER('i') AND LOWER('i')")).toEqual([expect.stringContaining("NOT LIKE '%i%'")]);
    expect(evidence(4, "SELECT employee_id FROM Employees ORDER BY employee_id DESC", "LOWER('a') AND LOWER('i')")).toEqual([]);
    expect(evidence(7, "SELECT (min_salary + max_salary)/3.20/2 AS avgpay FROM Jobs")).toEqual([expect.stringContaining("מלוא 5")]);
    expect(evidence(7, "SELECT (min_salary + max_salary)/2/3.20 AS avgpay FROM Jobs")).toEqual([]);
  });
});
