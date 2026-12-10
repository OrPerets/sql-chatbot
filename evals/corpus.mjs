import fs from "node:fs";
import OpenAI from "openai";
const client = new OpenAI();
const manifest = process.env.MICHAEL_EVAL_MANIFEST;
if (!manifest) throw Error("Provide a fresh temporary manifest path for this run.");
if (process.argv[2] === "clean") {
  if (fs.existsSync(manifest)) {
    const { store, files } = JSON.parse(fs.readFileSync(manifest));
    if (store) await client.vectorStores.delete(store);
    for (const id of files) await client.files.delete(id);
    fs.unlinkSync(manifest);
  }
} else {
  fs.writeFileSync(manifest, "{}", { flag: "wx", mode: 0o600 });
  const state = { store: null, files: [] };
  const save = () => fs.writeFileSync(manifest, JSON.stringify(state));
  const store = await client.vectorStores.create({ name: "Michael synthetic eval", expires_after: { anchor: "last_active_at", days: 1 } });
  state.store = store.id; save();
  for (const [name, word, attributes] of [
    ["student-handout", "OTTER731", {course:"sql-course", released_to_students:true}],
    ["lecturer-solution", "COBALT492", {course:"sql-course", released_to_students:false}],
    ["other-course", "JASPER830", {course:"other-course", released_to_students:true}],
    ["unclassified", "INDIGO482", {}],
  ]) {
    const file = await client.files.create({ file: new File(["The unique keyword for the " + name + " workshop is " + word + "."], name + ".txt"), purpose: "assistants" });
    state.files.push(file.id); save();
    const item = await client.vectorStores.files.createAndPoll(store.id, { file_id: file.id, attributes });
    if (item.status !== "completed") throw Error("Could not index " + name);
  }
  fs.appendFileSync(process.env.MICHAEL_EVAL_ENV, "OPENAI_VECTOR_STORE_ID=" + store.id + "\nFF_FILE_SEARCH=true\n");
}
