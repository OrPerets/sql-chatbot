import { compareFixture, runFixture } from "../sql-fixture";

const customers = [{ id: 1, name: "Noa" }, { id: 2, name: "Amir" }];
const orders = [{ id: 10, customer_id: 1 }, { id: 11, customer_id: 1 }];
const tables = [
  { name: "customers", columns: ["id", "name"], rows: customers },
  { name: "orders", columns: ["id", "customer_id"], rows: orders },
];
const projection = "SELECT c.name AS customer, o.id AS order_id FROM customers AS c ";
const condition = " JOIN orders AS o ON c.id = o.customer_id ORDER BY c.id, o.id";

export async function joinCounterexample(studentSql?: string) {
  const queries = [projection + "INNER" + condition, projection + "LEFT" + condition];
  if (studentSql) queries.push(studentSql);
  const [inner, left, submitted] = await runFixture(tables, queries);
  return { customers, orders, innerJoinRows: inner.rows, leftJoinRows: left.rows, columns: left.columns,
    ...(submitted && { task: "List every customer and each matching order, including customers without orders.",
      studentComparison: compareFixture(left, submitted, false) }) };
}
