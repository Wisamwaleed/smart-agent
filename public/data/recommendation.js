const fs = require("fs");
const path = require("path");

const productsFile = path.join(__dirname, "data", "products.json");
const usersFile = path.join(__dirname, "data", "users.json");
const eventsFile = path.join(__dirname, "data", "events.json");

function loadJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;

    const data = fs.readFileSync(file, "utf8");

    if (!data.trim()) return fallback;

    return JSON.parse(data);
  } catch (error) {
    console.error("JSON read error:", error.message);
    return fallback;
  }
}

function saveJson(file, data) {
  fs.writeFileSync(
    file,
    JSON.stringify(data, null, 2),
    "utf8"
  );
}

function recordEvent({
  userId,
  productId,
  type,
  searchText = ""
}) {
  const events = loadJson(eventsFile, []);

  events.push({
    userId,
    productId,
    type,
    searchText,
    time: new Date().toISOString()
  });

  if (events.length > 5000) {
    events.splice(0, events.length - 5000);
  }

  saveJson(eventsFile, events);
}

function getActionWeight(type) {
  const weights = {
    view: 1,
    click: 2,
    search: 2,
    favorite: 4,
    cart: 6,
    purchase: 10
  };

  return weights[type] || 1;
}

function buildUserProfile(userId) {
  const products = loadJson(productsFile, []);
  const events = loadJson(eventsFile, []);

  const categoryScores = {};
  const tagScores = {};
  let totalPrice = 0;
  let priceCount = 0;

  const userEvents = events.filter(
    event => event.userId === userId
  );

  for (const event of userEvents) {
    const product = products.find(
      item => item.id === event.productId
    );

    if (!product) continue;

    const weight = getActionWeight(event.type);

    categoryScores[product.category] =
      (categoryScores[product.category] || 0) + weight;

    for (const tag of product.tags || []) {
      tagScores[tag] =
        (tagScores[tag] || 0) + weight;
    }

    if (typeof product.price === "number") {
      totalPrice += product.price * weight;
      priceCount += weight;
    }
  }

  return {
    categoryScores,
    tagScores,
    preferredPrice:
      priceCount > 0
        ? totalPrice / priceCount
        : null
  };
}

function getTrendingScores() {
  const events = loadJson(eventsFile, []);

  const scores = {};
  const now = Date.now();

  for (const event of events) {
    const age =
      now - new Date(event.time).getTime();

    const hoursOld =
      age / (1000 * 60 * 60);

    if (hoursOld > 168) continue;

    const freshness =
      Math.max(0.2, 1 - hoursOld / 168);

    const weight =
      getActionWeight(event.type) * freshness;

    scores[event.productId] =
      (scores[event.productId] || 0) + weight;
  }

  return scores;
}

function scoreProduct(product, profile, trendingScores) {
  let score = 0;

  score += (product.popularity || 0) * 0.05;

  score +=
    (trendingScores[product.id] || 0) * 1.5;

  score +=
    (profile.categoryScores[product.category] || 0) * 3;

  for (const tag of product.tags || []) {
    score +=
      (profile.tagScores[tag] || 0) * 2;
  }

  if (
    profile.preferredPrice &&
    typeof product.price === "number"
  ) {
    const difference =
      Math.abs(
        product.price - profile.preferredPrice
      );

    const priceScore =
      Math.max(
        0,
        10 -
          difference /
            Math.max(
              profile.preferredPrice,
              1
            ) *
            10
      );

    score += priceScore;
  }

  if ((product.stock || 0) <= 0) {
    score -= 1000;
  }

  return score;
}

function getRecommendations(userId, limit = 5) {
  const products = loadJson(productsFile, []);

  const profile = buildUserProfile(userId);
  const trendingScores = getTrendingScores();

  return products
    .map(product => ({
      ...product,
      recommendationScore:
        scoreProduct(
          product,
          profile,
          trendingScores
        )
    }))
    .filter(product => product.stock > 0)
    .sort(
      (a, b) =>
        b.recommendationScore -
        a.recommendationScore
    )
    .slice(0, limit);
}

module.exports = {
  recordEvent,
  getRecommendations
};