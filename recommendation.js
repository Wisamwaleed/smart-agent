const fs = require("fs");
const path = require("path");

const productsFile = path.join(
  __dirname,
  "data",
  "products.json"
);

const eventsFile = path.join(
  __dirname,
  "data",
  "events.json"
);

const allowedEventTypes = new Set([
  "view",
  "click",
  "search",
  "favorite",
  "cart",
  "purchase"
]);

const USER_EVENT_HALF_LIFE_DAYS = 30;

function loadJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) {
      return fallback;
    }

    const data = fs.readFileSync(
      file,
      "utf8"
    );

    if (!data.trim()) {
      return fallback;
    }

    return JSON.parse(data);
  } catch (error) {
    console.error(
      "JSON read error:",
      error.message
    );

    return fallback;
  }
}

function loadArray(file) {
  const data = loadJson(file, []);
  return Array.isArray(data) ? data : [];
}

function saveJson(file, data) {
  const directory = path.dirname(file);
  const temporaryFile = `${file}.${process.pid}.tmp`;

  fs.mkdirSync(directory, {
    recursive: true
  });

  try {
    fs.writeFileSync(
      temporaryFile,
      JSON.stringify(data, null, 2),
      "utf8"
    );

    fs.renameSync(
      temporaryFile,
      file
    );
  } catch (error) {
    try {
      if (fs.existsSync(temporaryFile)) {
        fs.unlinkSync(temporaryFile);
      }
    } catch (cleanupError) {
      console.error(
        "Temporary file cleanup error:",
        cleanupError.message
      );
    }

    throw error;
  }
}

function normalizeArabic(text = "") {
  return String(text)
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/\u0640/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/[ىئ]/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ء/g, "");
}

function normalizeText(text = "") {
  return normalizeArabic(String(text))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function textWords(text = "") {
  const normalized = normalizeText(text);
  if (!normalized) {
    return [];
  }

  const rawWords = normalized
    .split(" ")
    .filter(word => word.length > 1);

  const wordsSet = new Set();

  for (const word of rawWords) {
    wordsSet.add(word);
    if (word.length > 3 && word.startsWith("ال")) {
      wordsSet.add(word.slice(2));
    }
  }

  return Array.from(wordsSet);
}

function recordEvent({
  userId,
  productId,
  type,
  searchText = ""
}) {
  const normalizedUserId =
    typeof userId === "string"
      ? userId.trim().slice(0, 128)
      : "";

  const normalizedProductId =
    typeof productId === "string"
      ? productId.trim().slice(0, 128)
      : null;

  const normalizedType =
    typeof type === "string"
      ? type.trim().toLowerCase()
      : "";

  if (!normalizedUserId) {
    throw new Error("userId غير صالح");
  }

  if (!allowedEventTypes.has(normalizedType)) {
    throw new Error("نوع الحدث غير صالح");
  }

  const events = loadArray(eventsFile);

  events.push({
    userId: normalizedUserId,
    productId: normalizedProductId,
    type: normalizedType,
    searchText:
      typeof searchText === "string"
        ? searchText.trim().slice(0, 500)
        : "",
    time: new Date().toISOString()
  });

  if (events.length > 5000) {
    events.splice(
      0,
      events.length - 5000
    );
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

function getEventRecencyWeight(
  eventTime,
  now = Date.now()
) {
  const parsedTime = Date.parse(eventTime);

  if (!Number.isFinite(parsedTime)) {
    return 0.25;
  }

  const ageMilliseconds = Math.max(
    0,
    now - parsedTime
  );

  const ageDays =
    ageMilliseconds /
    (1000 * 60 * 60 * 24);

  return Math.pow(
    0.5,
    ageDays / USER_EVENT_HALF_LIFE_DAYS
  );
}

function getUserEvents(userId, events) {
  return events.filter(
    event => event.userId === userId
  );
}

function buildUserProfile(
  userEvents,
  productById
) {
  const categoryScores = {};
  const tagScores = {};
  const searchWords = {};
  const now = Date.now();

  let totalPrice = 0;
  let priceCount = 0;

  for (const event of userEvents) {
    const recencyWeight =
      getEventRecencyWeight(
        event.time,
        now
      );

    if (
      event.type === "search" &&
      event.searchText
    ) {
      for (const word of textWords(event.searchText)) {
        searchWords[word] =
          (searchWords[word] || 0) +
          2 * recencyWeight;
      }
    }

    if (!event.productId) {
      continue;
    }

    const product = productById.get(
      event.productId
    );

    if (!product) {
      continue;
    }

    const weight =
      getActionWeight(event.type) *
      recencyWeight;

    if (product.category) {
      categoryScores[product.category] =
        (categoryScores[product.category] || 0) +
        weight;
    }

    for (const tag of product.tags || []) {
      tagScores[tag] =
        (tagScores[tag] || 0) + weight;
    }

    if (
      typeof product.price === "number" &&
      Number.isFinite(product.price)
    ) {
      totalPrice += product.price * weight;
      priceCount += weight;
    }
  }

  return {
    categoryScores,
    tagScores,
    searchWords,
    preferredPrice:
      priceCount > 0
        ? totalPrice / priceCount
        : null
  };
}

function getTrendingScores(events) {
  const scores = {};
  const now = Date.now();

  for (const event of events) {
    if (!event.productId) {
      continue;
    }

    const eventTime = Date.parse(event.time);

    if (!Number.isFinite(eventTime)) {
      continue;
    }

    const hoursOld =
      (now - eventTime) /
      (1000 * 60 * 60);

    if (hoursOld < 0 || hoursOld > 168) {
      continue;
    }

    const freshness = Math.max(
      0.2,
      1 - hoursOld / 168
    );

    const weight =
      getActionWeight(event.type) *
      freshness;

    scores[event.productId] =
      (scores[event.productId] || 0) +
      weight;
  }

  return scores;
}

function getProductSearchScore(
  product,
  searchWords
) {
  let score = 0;

  const productTextParts = [
    product.name,
    product.category,
    ...(Array.isArray(product.tags) ? product.tags : []),
    product.description
  ].filter(Boolean);

  const productText = normalizeText(productTextParts.join(" "));
  const productWordSet = new Set(textWords(productText));

  for (const [word, weight] of Object.entries(
    searchWords
  )) {
    if (!word) continue;

    const unalWord =
      word.length > 3 && word.startsWith("ال")
        ? word.slice(2)
        : word;

    if (productWordSet.has(word) || productWordSet.has(unalWord)) {
      score += weight * 8;
    } else if (
      productText.includes(word) ||
      (unalWord.length > 2 && productText.includes(unalWord))
    ) {
      score += weight * 4;
    }
  }

  return score;
}

function scoreProduct(
  product,
  profile,
  trendingScores
) {
  let score = 0;

  score +=
    (Number(product.popularity) || 0) *
    0.05;

  score +=
    (trendingScores[product.id] || 0) *
    1.5;

  const normalizedProductCat = normalizeText(product.category || "");
  let matchedCatScore = 0;

  for (const [cat, catWeight] of Object.entries(profile.categoryScores)) {
    if (cat === product.category || (normalizedProductCat && normalizeText(cat) === normalizedProductCat)) {
      matchedCatScore += catWeight;
    }
  }
  score += matchedCatScore * 3;

  const normalizedProductTags = (Array.isArray(product.tags) ? product.tags : []).map(normalizeText);
  let matchedTagScore = 0;

  for (const [tag, tagWeight] of Object.entries(profile.tagScores)) {
    const normTag = normalizeText(tag);
    if ((product.tags || []).includes(tag) || (normTag && normalizedProductTags.includes(normTag))) {
      matchedTagScore += tagWeight;
    }
  }
  score += matchedTagScore * 2;

  score += getProductSearchScore(
    product,
    profile.searchWords
  );

  if (
    profile.preferredPrice !== null &&
    typeof product.price === "number" &&
    Number.isFinite(product.price)
  ) {
    const difference = Math.abs(
      product.price -
      profile.preferredPrice
    );

    const priceScore = Math.max(
      0,
      10 -
        (difference /
          Math.max(
            profile.preferredPrice,
            1
          )) *
          10
    );

    score += priceScore;
  }

  if ((Number(product.stock) || 0) <= 0) {
    score -= 1000;
  }

  return score;
}

function getPurchasedIds(userEvents) {
  return new Set(
    userEvents
      .filter(
        event =>
          event.type === "purchase" &&
          event.productId
      )
      .map(event => event.productId)
  );
}

function getRecommendations(
  userId,
  limit = 5
) {
  const products = loadArray(productsFile);
  const events = loadArray(eventsFile);

  const normalizedUserId =
    typeof userId === "string"
      ? userId.trim().slice(0, 128)
      : "";

  if (!normalizedUserId) {
    throw new Error("userId غير صالح");
  }

  const normalizedLimit = Math.min(
    50,
    Math.max(
      1,
      Number.isInteger(limit)
        ? limit
        : 5
    )
  );

  const productById = new Map(
    products
      .filter(product => product && product.id)
      .map(product => [product.id, product])
  );

  const userEvents = getUserEvents(
    normalizedUserId,
    events
  );

  const profile = buildUserProfile(
    userEvents,
    productById
  );

  const trendingScores =
    getTrendingScores(events);

  const purchasedIds =
    getPurchasedIds(userEvents);

  return products
    .filter(
      product =>
        product &&
        product.id &&
        Number(product.stock) > 0 &&
        !purchasedIds.has(product.id)
    )
    .map(product => ({
      ...product,
      recommendationScore: scoreProduct(
        product,
        profile,
        trendingScores
      )
    }))
    .sort(
      (a, b) =>
        b.recommendationScore -
        a.recommendationScore
    )
    .slice(0, normalizedLimit);
}

module.exports = {
  recordEvent,
  getRecommendations
};