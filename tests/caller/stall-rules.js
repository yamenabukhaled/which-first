// Stallwise's own data: what a new food stall needs. It is our topic, in our words, and
// Which First? has never heard of it. All made up.
const contract = { document: "Shared kitchen contract", condition: "It must name you.", owed_within_days: 30 };
const rules = (inspectorNeeds) => [
  { office: "Night Market", name: "Rent a pitch", needs: [{ document: "Insurance certificate" }], gives: ["Pitch number"] },
  { office: "Stall Insurance", name: "Insure a stall", needs: [{ document: "Kitchen pass" }, { document: "Photo ID" }], gives: ["Insurance certificate"] },
  { office: "Clean Plate", name: "Inspect a kitchen", needs: [inspectorNeeds], gives: ["Kitchen pass"] },
];
const kind = rules({ document: "Pitch number", accepts_instead: [contract] });

/** What this page can ask, by name. Each one is an argument of find_loops. */
export const QUESTIONS = {
  "A loop, and one office that accepts something else": { services: kind },
  "The same loop, for someone with a shared kitchen contract": { services: kind, held: ["Photo ID", "Shared kitchen contract"], goals: ["Pitch number"] },
  "A loop with no way out": { services: rules({ document: "Pitch number" }) },
  "No loop": { services: rules({ document: "Kitchen plan" }) },
  "A mistake: a goal that no office mentions": { services: kind, goals: ["Parking permit"] },
};
