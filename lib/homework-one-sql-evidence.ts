import alasql from "./alasql-server.cjs";
import type { AIGradingInput } from "./ai-grading";

const questions: Record<string, number> = {
  "6af5bb505ee3b6532e362b4f": 1, "6af5bb515ee3b6532e362b51": 2,
  "6af5e25bbb0398fa8bb350bd": 4, "6af5e29d5d3808b8c04dafea": 5,
  "6af5e39e5d3808b8c04dafec": 6, "6af5e4135d3808b8c04dafee": 7,
  "6af5e4385d3808b8c04daff0": 8, "6af5e45d5d3808b8c04daff2": 9,
};

type Node = {
  columnid?: string; tableid?: string; as?: string; funcid?: string; args?: Node[];
  op?: string; right?: Node; left?: Node; value?: number | string; expression?: Node;
};
type Select = {
  columns: Node[];
  from?: Node[];
  joins?: Array<{ table?: Node; as?: string; on?: Node }>;
  order?: Array<{ direction: string; expression: Node }>;
  where?: Node;
};

function unwrap(node?: Node): Node | undefined {
  while (node?.right && !node.left && !node.op) node = node.right;
  return node;
}

function conjuncts(node?: Node): Node[] {
  const item = unwrap(node);
  if (!item) return [];
  return item.op === "AND" ? [...conjuncts(item.left), ...conjuncts(item.right)] : [item];
}

const knownColumns = new Set(["salary", "birth_date", "hire_date", "employee_id", "first_name", "last_name", "job_id", "job_title", "department_name", "department_id", "city", "street", "country"]);

function sortField(expression: Node, columns: Node[]): string | undefined {
  let item = unwrap(expression);
  // Resolve SELECT aliases and positional ORDER BY before drawing any conclusion.
  if (typeof item?.value === "number" && Number.isInteger(item.value)) {
    if (columns.some(col => col.columnid === "*")) return;
    item = unwrap(columns[item.value - 1]);
  } else if (item?.columnid && !item.tableid) {
    const aliases = columns.filter(col => col.as?.toLowerCase() === item?.columnid?.toLowerCase());
    if (aliases.length > 1) return;
    if (aliases.length === 1) item = unwrap(aliases[0]);
  }
  const col = item?.columnid?.toLowerCase();
  if (col && knownColumns.has(col)) return col;
  const left = unwrap(item?.left);
  if (item?.op === "-" && unwrap(item.right)?.columnid?.toLowerCase() === "birth_date" &&
      (left?.value === 2026 || (left?.funcid?.toLowerCase() === "year" && ["curdate", "now", "current_date"].includes(left.args?.[0]?.funcid?.toLowerCase() ?? "")))) return "age";
}

function checkOrder(number: number, query: Select): string[] {
  const multi = number === 6 || number === 8;
  const primary = number === 4 ? "employee_id" : number === 6 ? "age" : "salary";
  const direction = number === 4 || number === 6 ? "DESC" : "ASC";
  if (!query.order?.length) {
    return [`אין ORDER BY בשאילתת הפלט. רכיב המיון מקבל 0 מתוך ${multi ? 2 : 1} נקודות נכונות.`];
  }
  const fields = query.order.map(order => sortField(order.expression, query.columns));
  const first = fields[0];
  const facts: string[] = [];
  const yearSort = number === 6 && first === "birth_date";
  if (first && ((!yearSort && first !== primary) || query.order[0].direction !== (yearSort ? "ASC" : direction))) {
    facts.push(`המיון הראשי שנכתב הוא ${first} ${query.order[0].direction}. רכיב המיון הראשי מקבל 0 מתוך נקודה; נדרש ${primary} ${direction}.`);
  }
  if (!multi) return facts;
  const tieDirection = number === 6 ? "ASC" : "DESC";
  if (fields.length === 1 && first && first !== "hire_date") {
    facts.push(`יש רק מפתח מיון אחד וחסר מיון המשנה לפי Hire_date ${tieDirection}. רכיב מיון המשנה מקבל 0 מתוך נקודה.`);
  } else if (fields[1] === "hire_date" && query.order[1].direction !== tieDirection) {
    facts.push(`מיון המשנה לפי Hire_date הוא ${query.order[1].direction}; נדרש ${tieDirection}. רכיב מיון המשנה מקבל 0 מתוך נקודה.`);
  } else if (fields.length >= 2 && fields.every(Boolean) && !fields.includes("hire_date")) {
    facts.push(`מפתחות המיון אינם כוללים Hire_date ${tieDirection}. רכיב מיון המשנה מקבל 0 מתוך נקודה.`);
  }
  return facts;
}

function uniqueQualifierError(query: Select, names: Set<string>): string | undefined {
  const unknown = new Set<string>();
  function visit(node: unknown) {
    if (!node || typeof node !== "object") return;
    const item = node as Node;
    if (item.columnid && typeof item.tableid === "string" && /^[a-z_][a-z_0-9]*$/i.test(item.tableid) && !names.has(item.tableid.toLowerCase())) {
      unknown.add(item.tableid);
    }
    for (const child of Object.values(node)) visit(child);
  }
  visit(query);
  if (unknown.size) return `השאילתה מפנה לכינוי טבלה שלא הוגדר: ${[...unknown].join(", ")}. הסבירו את ההפניה החסרה והפחיתו לפחות חצי נקודת נכונות רק מהרכיב המתאים.`;
}

function variantFacts(n: number, reference: string, query: Select): string[] {
  const terms = conjuncts(query.where?.expression);
  if (n === 1) {
    const bounds = reference.match(/\bbirth_date\s*>\s*(\d+)\s+AND\s+(?:\w+\.)?birth_date\s*<\s*(\d+)/i);
    if (!bounds) return [];
    const low = Number(bounds[1]), high = Number(bounds[2]);
    if (high === low + 2) return [`בנוסח האישי הזה יש רק שנת לידה שלמה אחת בין ${low} ל-${high} ללא הקצוות. Birth_date = ${low + 1} שקול במדויק לשני הגבולות ומזכה במלוא 3 נקודות הסינון כשמומש.`];
    if (high === low + 1) return [`אין שנה שלמה בין ${low} ל-${high}. כאשר יושמו שני הגבולות המחמירים כנדרש, תוצאה ריקה נכונה ומזכה במלוא 3 נקודות סינון השנים.`];
  }
  if (n === 2) {
    const eur = reference.match(/salary\s*\/\s*3\.55\s*\)?\s*>\s*(\d+)/i);
    if (!eur) return [];
    const amount = Number(eur[1]), shekels = Math.round(amount * 355) / 100;
    const exact = terms.some(term => term.op === ">" && unwrap(term.left)?.columnid?.toLowerCase() === "salary" && unwrap(term.right)?.value === shekels);
    if (exact) return [`בנוסח זה ${amount} אירו כפול 3.55 הם ${shekels} ש"ח. השאילתה משתמשת ב-Salary > ${shekels}, תנאי נכון המזכה בכל 3 נקודות רכיבי השכר. החישוב המוקדם של הסף תקין. בשנת ההגשה YEAR(NOW()) שווה ל-2026.`];
  }
  if (n === 4) {
    const letters = [...reference.matchAll(/LOWER\(\s*'([a-z])'\s*\)/gi)].map(match => match[1].toLowerCase());
    if (letters.length === 2 && letters[0] === letters[1]) return [`אות ההכללה ואות ההחרגה שהוקצו שתיהן '${letters[0]}'. אם שני תנאי המדינה אכן מופיעים, LIKE '%${letters[0]}%' ו-NOT LIKE '%${letters[0]}%' נותנים יחד את כל 3 נקודות האותיות, והסתירה ותוצאת האפס צפויות.`];
  }
  if (n === 7) {
    const alternate = query.columns.some(col => {
      const outer = unwrap(col), inner = unwrap(outer?.left), sum = unwrap(inner?.left);
      const operands = [unwrap(sum?.left)?.columnid?.toLowerCase(), unwrap(sum?.right)?.columnid?.toLowerCase()];
      return outer?.op === "/" && unwrap(outer.right)?.value === 2 && inner?.op === "/" && unwrap(inner.right)?.value === 3.2 && sum?.op === "+" && operands.includes("min_salary") && operands.includes("max_salary");
    });
    if (alternate) return ["בחישוב שנכתב (Min_salary + Max_salary) / 3.20 / 2, סדר שתי החלוקות שקול בדיוק לממוצע טווח השכר ואז המרתו לדולרים. תנו את מלוא 5 נקודות שני רכיבי החישוב עבור ביטוי זה."];
  }
  return [];
}

/** Parse SQL as data. Complex queries remain for the model to assess on their own semantics. */
export function homeworkOneSqlEvidence(input: AIGradingInput, referenceSql?: string): string[] {
  const n = questions[input.questionId];
  if (!n || !input.studentSql) return [];
  let query: Select;
  try {
    const statements = alasql.parse(input.studentSql).statements;
    if (statements.length !== 1 || !Array.isArray(statements[0].columns)) return [];
    query = statements[0];
    // A second SELECT introduces a new namespace; compound queries also move the ordering scope.
    if (Object.keys(query).some(key => ["union", "unionall", "except", "intersect", "withs", "select", "exists", "queries"].includes(key)) ||
        !query.from?.every(table => typeof table.tableid === "string") || query.joins?.some(join => !join.table?.tableid)) return [];
  } catch {
    return [];
  }
  const facts = variantFacts(n, referenceSql ?? "", query);
  if ([4, 5, 6, 8].includes(n)) facts.push(...checkOrder(n, query));
  const sources = [...(query.from ?? []), ...(query.joins ?? []).map(join => ({ tableid: join.table!.tableid, as: join.as }))];
  const tables = new Set(sources.map(source => source.tableid!.toLowerCase()));
  if (n === 5 && query.columns.length === 3) {
    const cols = query.columns.map(col => col.columnid?.toLowerCase());
    if (["employee_id", "job_id", "department_name"].every(name => cols.includes(name))) facts.push("ב-SELECT מופיעים מזהה העובד, קוד העבודה ושם המחלקה בלבד. Salary חסרה מהפלט גם אם מופיעה בסינון או במיון. רכיב ההצגה מקבל לכל היותר 1.5 מתוך 2.");
  }
  if (n === 9 && tables.has("employees") && ["jobs", "departments", "locations"].some(name => tables.has(name)) && query.columns.some(col => col.columnid === "*" && !col.tableid)) {
    facts.push("SELECT * בלתי מסויג מעל צירוף הטבלאות מחזיר גם עמודות שאינן של העובד. הוא מקבל לכל היותר 1 מתוך 2 נקודות ההצגה. Employees.* או כינוי העובד עם .* היו מגבילים את הפלט.");
  }
  if (n === 8) {
    const names = new Set(sources.flatMap(source => [source.tableid!, source.as ?? source.tableid!]).map(name => name.toLowerCase()));
    const invalid = uniqueQualifierError(query, names);
    if (invalid) facts.push(invalid);
    const locationNames = new Set(sources.filter(source => source.tableid?.toLowerCase() === "locations").flatMap(source => [source.tableid!, source.as ?? source.tableid!]).map(name => name.toLowerCase()));
    for (const term of conjuncts(query.where?.expression)) {
      if (term.op !== "=" || !locationNames.size) continue;
      const a = unwrap(term.left), b = unwrap(term.right);
      const column = a?.columnid ? a : b;
      const val = a?.columnid ? b?.value : a?.value;
      if (column?.columnid?.toLowerCase() === "city" && (!column.tableid || locationNames.has(column.tableid.toLowerCase())) && typeof val === "string" && val.toLowerCase() === "tokyo" && val !== "Tokyo") {
        facts.push(`תנאי WHERE מחייב השוואה ישירה של City לערך '${val}'. שוויון רגיל רגיש לרישיות, והערך השמור הוא 'Tokyo'. נבחרו העיר והעמודה המיועדות אך הסינון מחמיץ את העובדים; תנו עד 2 מתוך 3 נקודות לסינון העיר.`);
        break;
      }
    }
  }
  return facts;
}
