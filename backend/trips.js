const express = require("express");
const { ObjectId } = require("mongodb");

const destinations = [
  "Chiang Mai", "Chiang Rai", "Pattaya", "Phuket", "Bangkok", "Krabi", "Rayong",
  "Hua Hin", "Cha-am", "Kanchanaburi", "Koh Samui", "Nakhon Nayok", "Khao Kho",
  "Khao Yai", "Koh Phi Phi", "Koh Tao", "Koh Phangan", "Koh Lipe", "Koh Chang",
  "Koh Samet", "Ayutthaya", "Sukhothai", "Koh Larn"
];

const integer = (min, max) => value => Number.isSafeInteger(value) && value >= min && value <= max;
const optional = check => value => value === null || check(value);
const text = limit => value => typeof value === "string" && value.length <= limit;
const choice = (...values) => value => values.includes(value);
const flag = value => typeof value === "boolean";
const money = integer(0, 1e10);
const calendarDay = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);

// Only planner fields may be stored. Owner, status and timestamps come from the API.
function matches(value, schema) {
  return value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === Object.keys(schema).length
    && Object.entries(schema).every(([key, validate]) => Object.hasOwn(value, key) && validate(value[key]));
}

const daySchema = { day: integer(1, 30), morning: text(1000), afternoon: text(1000), evening: text(1000) };
const mealSchema = {
  day: integer(1, 30), meal: choice("Breakfast", "Lunch", "Dinner"), restaurant: text(250),
  preference: choice("Breakfast at hotel", "Local favorites & hidden gems", "Halal-friendly",
    "Vegetarian-friendly", "High-end restaurant", "Surprise me")
};
const planSchema = {
  destination: choice(...destinations), startDate: calendarDay, days: integer(1, 30), customDuration: flag,
  adults: integer(1, 12), children: integer(0, 11), seniors: integer(0, 11),
  style: choice("Slow & serene", "Social & vibrant", "Family explorer", "Island reset"),
  pickup: choice("Airport or station", "Hotel", "Meet in the city", "No pickup needed"),
  arrivalDetails: text(500), mustSee: text(1000),
  accessibility: choice("none", "step-free", "wheelchair", "reduced-walking", "sensory", "other"),
  accessibilityNotes: text(500), specialRequest: text(2000),
  budgetMin: optional(integer(1000, 1e10)), budgetMax: optional(integer(1000, 1e10)),
  tier: choice("budget", "mid", "premium"), hotel: text(20),
  roomCategory: choice("normal", "family", "presidential"),
  roomView: choice("standard", "landscape", "mountain", "sea"), bedType: choice("single", "twin", "king"),
  rooms: integer(1, 12), roomCountAutomatic: flag,
  transport: choice("none", "car", "moto", "driver"), vehicleType: text(50), vehicleModel: text(150),
  vehicles: integer(1, 12), vehicleCountAutomatic: flag,
  mealMin: optional(money), mealMax: optional(money), fineDining: flag,
  appliedMealAllowance: optional(money), appliedBestFitOverage: flag,
  meals: value => Array.isArray(value) && value.length <= 90 && value.every(meal => matches(meal, mealSchema)),
  itineraryCustomized: flag,
  itinerary: value => Array.isArray(value) && value.length <= 30 && value.every(day => matches(day, daySchema)),
  // Informational client estimate only. Never use this as a quote or payment amount.
  estimate: integer(0, 2e10)
};

function validPlan(plan) {
  if (!matches(plan, planSchema)) return false;
  return plan.adults + plan.children + plan.seniors <= 12
    && (plan.customDuration || [1, 3, 7, 14].includes(plan.days))
    && (plan.budgetMin === null || plan.budgetMax === null || plan.budgetMin <= plan.budgetMax)
    && (plan.mealMin === null || plan.mealMax === null || plan.mealMin <= plan.mealMax)
    && (["own", "recommend"].includes(plan.hotel) || [0, 1, 2].some(index => plan.hotel === plan.tier + "-" + index))
    && !(plan.destination === "Koh Larn" && ["car", "driver"].includes(plan.transport))
    && (plan.transport === "none" || (plan.vehicleType && plan.vehicleModel))
    && plan.itinerary.length === plan.days && plan.itinerary.every((day, i) => day.day === i + 1)
    && plan.meals.every(meal => meal.day <= plan.days)
    && new Set(plan.meals.map(meal => meal.day + meal.meal)).size === plan.meals.length;
}

function summary({ _id, status, updatedAt, plan }) {
  const { destination, startDate, days, adults, children, seniors, estimate } = plan;
  return { id: String(_id), status, updatedAt, destination, startDate, days, travelers: adults + children + seniors, estimate };
}

function tripRouter(getCollection) {
  const router = express.Router();
  const owner = req => ({ ownerId: req.authenticatedUser._id });
  const missing = res => res.status(404).json({ error: "Trip not found. Refresh My trips and try again." });
  const invalid = res => res.status(400).json({ error: "Check the trip details before saving." });
  const filter = req => ({ ...owner(req), _id: new ObjectId(req.params.id) });

  router.param("id", (req, res, next, id) => ObjectId.isValid(id) ? next() : missing(res));

  router.get("/", async (req, res) => {
    const projection = { status: 1, updatedAt: 1, "plan.destination": 1, "plan.startDate": 1,
      "plan.days": 1, "plan.adults": 1, "plan.children": 1, "plan.seniors": 1, "plan.estimate": 1 };
    const records = await getCollection().find(owner(req), { projection }).sort({ updatedAt: -1 }).toArray();
    res.json({ trips: records.map(summary) });
  });

  router.get("/:id", async (req, res) => {
    const record = await getCollection().findOne(filter(req));
    if (!record) return missing(res);
    res.json({ trip: { ...summary(record), plan: record.plan } });
  });

  const create = status => async (req, res) => {
    const plan = req.body;
    if (!validPlan(plan)) return invalid(res);
    if (status === "pending" && (plan.budgetMin === null || plan.budgetMax === null
      || (plan.mealMin === null) !== (plan.mealMax === null))) return invalid(res);
    const now = new Date();
    const record = { ...owner(req), plan, status, createdAt: now, updatedAt: now };
    const { insertedId } = await getCollection().insertOne(record);
    res.status(201).json({ trip: summary({ ...record, _id: insertedId }) });
  };
  router.post("/", create("draft"));
  router.post("/requests", create("pending"));

  router.put("/:id", async (req, res) => {
    if (!validPlan(req.body)) return invalid(res);
    const result = await getCollection().updateOne(
      { ...filter(req), status: "draft" }, { $set: { plan: req.body, updatedAt: new Date() } }
    );
    if (!result.matchedCount) return missing(res);
    res.json({ id: req.params.id });
  });

  router.delete("/:id", async (req, res) => {
    const result = await getCollection().deleteOne({ ...filter(req), status: "draft" });
    if (!result.deletedCount) return missing(res);
    res.json({ id: req.params.id });
  });

  router.post("/:id/cancel", async (req, res) => {
    const result = await getCollection().updateOne(
      { ...filter(req), status: "pending" }, { $set: { status: "cancelled", updatedAt: new Date() } }
    );
    if (!result.matchedCount) return missing(res);
    res.json({ id: req.params.id, status: "cancelled" });
  });

  return router;
}

module.exports = { tripRouter };
