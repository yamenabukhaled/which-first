import { askWhichFirst } from "./ask-which-first.js";

document.querySelector("#find-loops").addEventListener("click", async () => {
  const answer = await askWhichFirst({
    services: [
      { office: "Gym", name: "Join", needs: [{ document: "Health check" }], gives: ["Member card"] },
      {
        office: "Doctor",
        name: "Get a health check",
        needs: [{ document: "Member card", accepts_instead: [{ document: "Passport", condition: "It must be valid." }] }],
        gives: ["Health check"],
      },
    ],
  });
  document.querySelector("#answer").textContent = answer.ok ? answer.summary : answer.reason;
});
