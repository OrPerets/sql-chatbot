import type { AIGradingInput } from "./ai-grading";
import type { Question } from "../app/homework/types";
import { homeworkOneSqlEvidence } from "./homework-one-sql-evidence";

// The November 24, 2026 assignment has both a MongoDB _id and an application id.
const homeworkIds = new Set(["6af5ba685ee3b6532e362b4e", "6af5ba685ee3b6532e362b4d"]);
const ageThresholdQuestionId = "6af5bb515ee3b6532e362b51";

type QuestionGuide = {
  correctness: Array<[points: number, requirement: string]>;
  guidance: string;
  correctReference?: (sql: string) => string;
  expectedSchema?: AIGradingInput["expectedSchema"];
};

function correctAge(sql: string): string {
  // All eight Birth_date values in the assigned data are integer years.
  return sql.replace(
    /TIMESTAMPDIFF\(\s*YEAR\s*,\s*((?:\w+\.)?birth_date)\s*,\s*CURDATE\(\)\s*\)/gi,
    "(2026 - $1)",
  );
}

function ageThresholdGuidance(instructions: string, referenceSql?: string): string {
  const match = instructions.match(/גילם\s+פחות\s+מ[\s\-־–]*(\d+)\b/u)
    ?? referenceSql?.match(/\b2026\s*-\s*(?:\w+\.)?birth_date\s*\)?\s*<\s*(\d+)\b/i);
  if (!match) return "";
  const maxAge = Number(match[1]);
  const cutoff = 2026 - maxAge;
  return `בנוסח זה שלושה תנאים זהים: (2026 - Birth_date) < ${maxAge}, או Birth_date > ${cutoff}, או Birth_date >= ${cutoff + 1}. שנת הלידה היא מספר שלם. כל אחד משלושת התנאים מקבל את מלוא ארבע נקודות הגיל. שימוש מפורש בשנה הקבועה הנכונה תקין גם בקריאות ובמשוב.`;
}

const guides: Record<string, QuestionGuide> = {
  "6af5bb505ee3b6532e362b4f": {
    correctness: [
      [2, "שם פרטי, שם משפחה ושנת הלידה המקורית מטבלת העובדים"],
      [3, "שנת הלידה בין שתי השנים שהוקצו ללא הקצוות (1.5 לכל קצה)"],
      [3, "המשכורת בטווח שהוקצה כולל הקצוות (1.5 לכל קצה)"],
    ],
    guidance: "Birth_date הוא שנת לידה מספרית. בחירה ישירה של העמודה נכונה. YEAR(Birth_date) מחזיר 1970 במנוע הקורס. BETWEEN נכון לשכר. שימוש ב-BETWEEN לשנים עם קצוות שהותאמו בשנה שקול להשוואות מחמירות.",
    correctReference: sql => sql.replace(/YEAR\(\s*((?:\w+\.)?birth_date)\s*\)/gi, "$1").replace(/=</g, "<="),
  },
  [ageThresholdQuestionId]: {
    correctness: [
      [1, "שם משפחה ושם פרטי של עובדים"],
      [2, "חישוב גיל לפי שנת הלידה המספרית בשנת ההגשה, או תנאי שקול על שנת הלידה"],
      [2, "בדיקת גיל קטן ממש מהסף שהוקצה"],
      [2, "המרה נכונה בין שקלים לאירו בשער 3.55"],
      [1, "בדיקת משכורת גדולה ממש מהסכום שהוקצה במטבע המתאים"],
    ],
    guidance: "2026 פחות Birth_date נותן גיל בדיוק הנתונים הזמין. גם השוואה ישירה לשנת לידה גבולית שקולה. קבלו salary / 3.55 מול סכום האירו או salary מול סכום האירו כפול 3.55. אין לדרוש יום הולדת או פונקציית תאריך.",
    correctReference: correctAge,
  },
  "6af5bb515ee3b6532e362b53": {
    correctness: [
      [1, "שם משפחה, שם פרטי ומשכורת מקורית בפלט"],
      [2, "זיהוי העובדים שתפקידם clerk"],
      [2, "זיהוי העובדים שמחלקתם נמצאת בישראל"],
      [3, "משכורת חדשה לאחר ההעלאה באחוז המדויק שהוקצה"],
    ],
    guidance: "מספר או מכפיל קבוע שמתאים לאחוז שהסטודנט קיבל תקין. אם המבנה החשבוני נכון והאחוז שגוי, תנו לכל היותר נקודה אחת משלוש הנקודות לחישוב. נדרשת הצגת השכר החדש לצד הישן.",
  },
  "6af5e25bbb0398fa8bb350bd": {
    correctness: [
      [1, "הצגת מזהה העובד"],
      [1, "קישור העובד דרך המחלקה למיקומו"],
      [2, "אורך שם העיר שווה בדיוק למספר שהוקצה"],
      [1.5, "שם המדינה מכיל את אות ההכללה שהוקצתה"],
      [1.5, "שם המדינה אינו מכיל את אות ההחרגה שהוקצתה"],
      [1, "מיון מזהה העובד בסדר יורד"],
    ],
    guidance: "בדקו בנפרד את שתי האותיות והאורך. LIKE ו-NOT LIKE מתאימים לאות שהוקצתה בכל רישיות במנוע הקורס גם ללא LOWER או UPPER. LENGTH או דפוס LIKE עם המספר המדויק של קווים תחתונים תקינים. בחלק מהנוסחים שתי האותיות זהות ולכן התנאים סותרים. פלט ריק יכול להיות נכון גם כאשר הן שונות. בחנו אם הביטוי מממש את תנאי הנוסח.",
    correctReference: sql => sql
      .replace(/\bAND\s+WHERE\b/i, "AND")
      .replace(/(\b(?:\w+\.)?city)\s+LIKE\s+REPEAT\(\s*'_'\s*,\s*(\d+)\s*\)/i, "LENGTH($1) = $2"),
  },
  "6af5e29d5d3808b8c04dafea": {
    correctness: [
      [2, "מזהה העובד, קוד העבודה, שם המחלקה והמשכורת בפלט"],
      [1, "קישור נכון בין העובד למחלקה שלו"],
      [1, "משכורת גדולה או שווה לסף שהוקצה"],
      [1.5, "שם המשפחה מכיל את האות שהוקצתה לו"],
      [1.5, "שם המחלקה אינו מכיל את האות שהוקצתה לו"],
      [1, "מיון לפי משכורת בסדר עולה"],
    ],
    guidance: "במנוע הקורס שם המשפחה והמחלקה נבדקים עם LIKE ו-NOT LIKE ללא תלות ברישיות. תנו את מלוא נקודות הסינון כשהאות והעמודה נכונות גם ללא UPPER או LOWER. אין להפחית קריאות או לבקש הוספת פונקציה בגלל רישיות זו. ORDER BY salary ללא ASC פירושו מיון עולה. צירוף עודף שמסנן או מכפיל עובדים הוא שגיאת נכונות בהתאם להשפעתו.",
  },
  "6af5e39e5d3808b8c04dafec": {
    correctness: [
      [1, "מזהה העובד בפלט"],
      [2, "גיל העובד מחושב משנת הלידה המספרית בשנת ההגשה"],
      [1, "קישור העובד דרך מחלקתו למיקום"],
      [2, "שם הרחוב מכיל את האות שהוקצתה"],
      [1, "מיון ראשי לפי גיל יורד"],
      [1, "מיון משני לפי תאריך תחילת עבודה עולה"],
    ],
    guidance: "קבלו 2026 פחות Birth_date וגם ביטוי שקול לשנת ההגשה. מיון לפי שנת לידה בסדר עולה שקול למיון לפי גיל יורד. LIKE ברחוב מתאים לאות בכל רישיות גם ללא LOWER או UPPER. החלפת האות באות אחרת שגויה גם אם במקרה מתקבל אותו פלט.",
    correctReference: correctAge,
  },
  "6af5e4135d3808b8c04dafee": {
    correctness: [
      [2, "חישוב ברמת תחום העיסוק הנכון עם שורה לכל תפקיד לפי הפרשנות שנבחרה"],
      [3, "ממוצע תקין לפי אחת משתי הפרשנויות המותרות"],
      [2, "המרת המשכורת משקלים לדולרים בחלוקה ב-3.20 או בחישוב שקול"],
      [1, "תיאור התפקיד והממוצע בסכמת הפלט המבוקשת job_title, average_of_salary_in_dollars"],
    ],
    guidance: "שתי פרשנויות זכאיות למלוא הניקוד כאשר המימוש נכון: (א) אמצע טווח השכר בתקן, (min_salary + max_salary) / 2 מטבלת Jobs; (ב) ממוצע המשכורות שמשולמות בפועל לעובדים בכל תפקיד באמצעות קישור תקין וקיבוץ לפי התפקיד. קבלו AVG(Salary) של כל קבוצה או חישוב שקול. ממוצע גלובלי שחוזר בכל שורה, מכפלה קרטזית או סכומי שכר של תפקיד אחר שגויים.",
  },
  "6af5e4385d3808b8c04daff0": {
    correctness: [
      [1, "שם משפחה, שם פרטי ותיאור התפקיד בפלט"],
      [2, "קישור כל עובד לתפקידו ולמיקום מחלקתו"],
      [3, "הגבלת העובדים לעיר טוקיו"],
      [1, "מיון ראשי לפי משכורת עולה"],
      [1, "מיון משני לפי תאריך תחילת עבודה יורד"],
    ],
    guidance: "הערך השמור בעיר הוא Tokyo. השוואה ישירה city = 'Tokyo' תקינה ומקבלת מלוא נקודות הסינון ללא LOWER או UPPER. השוואת מחרוזות עם = רגישה לרישיות במנוע, ולכן city = 'tokyo' לא תואם לערך הזה. השמטת סינון טוקיו גורעת את שלוש נקודות הסינון. השמטת המיון המשני גורעת נקודה אחת.",
  },
  "6af5e45d5d3808b8c04daff2": {
    correctness: [
      [2, "כל שמונה עמודות העובד בלבד באמצעות e.* או רשימה שקולה"],
      [1, "קישור למחלקה ולנתוני התפקיד הרלוונטיים או סינון שקול"],
      [3, "שם המחלקה מכיל לפחות שלוש הופעות של e, כולל הופעות רצופות ולא רצופות"],
      [2, "החרגת המהנדסים"],
    ],
    guidance: "בנתונים המצורפים אין מחלקה מתאימה ולכן פלט ריק נכון. בדקו את התנאי גם על שם כמו eee ועל eXeYe. LIKE '%e%e%e%' תקין גם ללא LOWER או UPPER במנוע הקורס. התבנית '%eee%' דורשת רצף, ודפוס שדורש תו בין ההופעות מחמיץ רצף. יש לנקד את מה שהתנאי באמת בודק.",
    expectedSchema: [
      { column: "Employee_id", type: "string" },
      { column: "First_name", type: "string" },
      { column: "Last_name", type: "string" },
      { column: "Birth_date", type: "number" },
      { column: "Hire_date", type: "string" },
      { column: "Job_id", type: "string" },
      { column: "Salary", type: "number" },
      { column: "Department_id", type: "number" },
    ],
  },
  "6af5e496bb0398fa8bb350bf": {
    correctness: [
      [1, "הצגת שם המשפחה בלבד"],
      [1, "קישור העובד לעיר ולרחוב של מחלקתו"],
      [2, "שם המשפחה מתחיל ב-A או השם הפרטי מסתיים ב-A"],
      [2, "העיר מכילה מקף או הרחוב מכיל מקף"],
      [2, "שתי קבוצות התנאים מתקיימות יחד לכל עובד שמוחזר"],
    ],
    guidance: "המבנה הוא (תנאי שם אחד OR תנאי שם שני) AND (תנאי עיר OR תנאי רחוב). דפוסי השמות LIKE 'A%' ו-LIKE '%A' מכסים גם a קטנה ללא LOWER או UPPER במנוע הקורס. קבלו גם פירוק שקול. בדקו אם עובד שעומד רק בתנאי השם עלול להופיע עקב קדימות האופרטורים.",
  },
};

const sharedGuidance = [
  "המחוון למטלה שהוגשה בנובמבר 2026 מקצה 8 נקודות לנכונות ו-2 לקריאות ושימוש נכון בפונקציות. חשבו את הנכונות מסכום רכיבי השאלה שלהלן. העניקו ניקוד חלקי לרכיב שמומש בחלקו. זקפו כל שגיאה רק לרכיבים שהיא פוגעת בהם ואל תענישו פעמיים על אותו ליקוי.",
  "לקריאות ושימוש נכון בפונקציות: 2 לשאילתה רלוונטית וברורה, 1 אם יש ליקוי ממשי בקריאות או שימוש מיותר ומסורבל, 0 לתשובה בלתי רלוונטית או בלתי מובנת. שימוש בחשבון פשוט או היעדר פונקציה שאינה נחוצה תקין. תשובה ריקה או שאין בה שום ניסיון לענות לשאלה מקבלת אפס בסך הכול.",
  "קבלו SQL שקול, כולל חיבורים מפורשים או רשימת טבלאות עם תנאי קישור מלאים, שאילתות משנה, כינויים שונים וערכים קבועים שתואמים בדיוק לנוסח האישי. הבדלי רישיות בכתיבת SQL או העדר כינוי שלא נדרש אינם ליקוי. השוו את הערכים למטלה האישית. הסבירו בעברית איזה ערך, תנאי, עמודה או מיון שגויים אם יש כאלה.",
  "כלל רישיות מאומת במנוע הקורס: LIKE ו-NOT LIKE אינם רגישים לרישיות. למשל Finance LIKE '%f%' מתקיים. UPPER ו-LOWER בפתרון הייחוס הם רשות עבור דפוסים אלה. שאילתת LIKE שקולה בלעדיהם זכאית לאותו ניקוד לנכונות ולקריאות. השוואת טקסט באמצעות = רגישה לרישיות, והערכים בנתונים כוללים Israel, clerk, Tokyo, engineer.",
  "הכריעו על פי משמעות השאילתה. הרצה ריקה, תצוגה מקדימה חסרה או כשל ייחודי למנוע ההוראה אינם כשלעצמם שגיאה. התאמת התוצאה על המדגם לבדה אינה מוכיחה נכונות. בדקו תנאי גבול והציעו לעצמכם שורת דוגמה שתפריד בין תנאים שונים.",
  "סכמת הנתונים: Employees(Employee_id, First_name, Last_name, Birth_date, Hire_date, Job_id, Salary, Department_id), Jobs(Job_id, Job_title, Min_salary, Max_salary), Departments(Department_id, Department_name, Location_id), Locations(Location_id, Country, City, Street). Birth_date מכיל שנה מספרית בלבד, למשל 2001. Hire_date הוא תאריך בפורמט YYYY-MM-DD.",
];

/** Apply the November 2026 homework rubric after rendering the individual student's question. */
export function enrichHomeworkOneGradingInput(
  setId: string,
  input: AIGradingInput,
  question?: Pick<Question, "gradingPolicy" | "templateId">,
): AIGradingInput {
  if (!homeworkIds.has(setId)) return input;
  const guideId = guides[input.questionId] ? input.questionId : question?.templateId ?? input.questionId;
  const guide = guides[guideId];
  if (!guide) return input;

  if (/\{\{\s*\w+\s*\}\}/.test([input.questionPrompt, input.questionInstructions, input.referenceSql].join("\n"))) {
    throw new Error("Homework 1 grading requires the student's rendered question and reference.");
  }

  const components = guide.correctness.map(([points, requirement]) => `- ${points} נק׳ — ${requirement}`);
  const referenceSql = input.referenceSql && guide.correctReference ? guide.correctReference(input.referenceSql) : input.referenceSql;
  if (guideId === ageThresholdQuestionId) {
    components.push(ageThresholdGuidance(input.questionInstructions, referenceSql));
  }
  const facts = homeworkOneSqlEvidence({ ...input, questionId: guideId }, referenceSql);
  return {
    ...input,
    gradingProfile: "sql-correctness-readability",
    ...(question?.gradingPolicy === "hw1-2026-11-24-weighted" && { gradingPolicy: question.gradingPolicy }),
    questionInstructions: [input.questionInstructions, ...sharedGuidance, ...components, guide.guidance, ...facts].join("\n"),
    referenceSql,
    expectedSchema: guide.expectedSchema ?? input.expectedSchema,
  };
}
