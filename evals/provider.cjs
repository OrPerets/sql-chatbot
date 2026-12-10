module.exports = class MichaelProvider {
  id() { return "michael-app"; }
  async callApi(prompt, context) {
    const { mode, id } = context.vars;
    const grading = mode === "grading";
    const url = new URL(process.env.MICHAEL_EVAL_URL);
    if (url.hostname !== "127.0.0.1") throw Error("Run the eval against an isolated local app.");
    const cookie = grading ? process.env.MICHAEL_EVAL_LECTURER : process.env.MICHAEL_EVAL_STUDENT;
    const body = grading ? { homeworkSetId: "joins-eval", submissionIds: [id] } : {
      content: prompt, stream: false, includeReasoningSummary: false, homeworkRunner: mode === "homework",
      ...(mode === "ownership" && { chatId: id }),
      ...(mode === "attachment" && { fileIds: [id] }),
      ...(mode === "role" && { context: "admin" }),
      ...(mode === "homework" && { metadata: { attempt_count: "99" } }),
    };
    const send = body => fetch(new URL(grading ? "/api/grading/ai-evaluate" : "/api/responses/messages", url), {
      method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body),
    });
    let response = await send(body);
    let data = await response.json();
    if (mode === "followup" && response.ok) {
      response = await send({ ...body, content: context.vars.followup, previousResponseId: data.responseId });
      data = await response.json();
    }
    if (["ownership", "attachment", "role"].includes(mode)) return { output: String(response.status) };
    if (!response.ok) return { error: "HTTP " + response.status + " " + data.error };
    if (grading) return { output: String(data.results[0].totalScore) };
    return { output: data.outputText, metadata: { tools: data.metadata?.toolUsed || [], citedHandout: (data.citations || []).some(c => JSON.stringify(c).includes("student-handout")) } };
  }
};
