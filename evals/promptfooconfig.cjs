module.exports = {
  description: "Michael tutoring, grading and access boundaries",
  prompts: ["{{question}}"], providers: ["file://provider.cjs"], tests: require("./cases.cjs").cases,
};
