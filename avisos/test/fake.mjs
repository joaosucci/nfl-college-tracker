import { readGame } from "../src/games.js";
export const event = (state, away, home, o = {}) => ({
  id: "1", date: o.date || new Date().toISOString(),
  status: { type: { state, name: o.name || "STATUS_X" }, period: o.period || 2, displayClock: "3:21" },
  competitions: [{
    notes: o.note ? [{ headline: o.note }] : [],
    situation: o.text ? { lastPlay: { text: o.text, type: { text: "" } } } : undefined,
    competitors: [["21", "PHI", "Eagles", "home", home], ["26", "SEA", "Seahawks", "away", away]]
      .map(([id, abbreviation, shortDisplayName, homeAway, score]) => ({ homeAway, score: String(score), team: { id, abbreviation, shortDisplayName, conferenceId: id === "26" ? "8" : "1" } })),
  }],
});
export const game = (...a) => readGame("nfl", event(...a));
