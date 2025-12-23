/**
 * Open Food Facts API Service
 * Handles communication with the Open Food Facts API for allergen data
 */

const BASE_URL = "https://world.openfoodfacts.org";
const SEARCH_URL = `${BASE_URL}/cgi/search.pl`;

// Cache for API responses to reduce duplicate calls
const cache = new Map();
const CACHE_TTL = 3600000; // 1 hour in milliseconds

/**
 * Search for a product/ingredient in Open Food Facts
 * @param {string} query - Search query (ingredient name)
 * @param {Object} options - Search options
 * @returns {Promise<Object>} Search results with allergen information
 */
export async function searchIngredient(query, options = {}) {
  const { pageSize = 10, useCache = true, timeout = 10000 } = options;

  // Handle empty or invalid queries
  if (!query || typeof query !== "string" || query.trim().length === 0) {
    return {
      query: query || "",
      found: false,
      count: 0,
      products: [],
      error: "Invalid or empty query",
    };
  }

  const normalizedQuery = query.trim();
  const cacheKey = `search:${normalizedQuery.toLowerCase()}`;

  // Check cache
  if (useCache && cache.has(cacheKey)) {
    const cached = cache.get(cacheKey);
    if (Date.now() - cached.timestamp < CACHE_TTL) {
      return cached.data;
    }
    cache.delete(cacheKey);
  }

  const params = new URLSearchParams({
    search_terms: normalizedQuery,
    search_simple: "1",
    action: "process",
    json: "1",
    page_size: pageSize.toString(),
    fields:
      "product_name,allergens,allergens_tags,allergens_from_ingredients,ingredients_text,categories_tags",
  });

  try {
    // Create abort controller for timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    const response = await fetch(`${SEARCH_URL}?${params}`, {
      headers: {
        "User-Agent":
          "AllergenLabelGenerator/1.0 (https://github.com/allergen-label-generator)",
      },
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`API request failed with status ${response.status}`);
    }

    const data = await response.json();

    const result = {
      query,
      found: data.count > 0,
      count: data.count,
      products: (data.products || []).map((product) => ({
        name: product.product_name,
        allergens: extractAllergens(product),
        allergenTags: product.allergens_tags || [],
        allergensFromIngredients: product.allergens_from_ingredients || "",
        categories: product.categories_tags || [],
      })),
    };

    // Cache the result
    if (useCache) {
      cache.set(cacheKey, {
        data: result,
        timestamp: Date.now(),
      });
    }

    return result;
  } catch (error) {
    const errorMessage =
      error.name === "AbortError"
        ? `Request timeout after ${timeout}ms`
        : error.message;
    console.error(`Error searching for "${normalizedQuery}":`, errorMessage);
    return {
      query: normalizedQuery,
      found: false,
      count: 0,
      products: [],
      error: errorMessage,
    };
  }
}

/**
 * Search for a product by barcode
 * @param {string} barcode - Product barcode
 * @returns {Promise<Object>} Product information with allergens
 */
export async function getProductByBarcode(barcode) {
  const cacheKey = `barcode:${barcode}`;

  if (cache.has(cacheKey)) {
    const cached = cache.get(cacheKey);
    if (Date.now() - cached.timestamp < CACHE_TTL) {
      return cached.data;
    }
    cache.delete(cacheKey);
  }

  try {
    const response = await fetch(`${BASE_URL}/api/v0/product/${barcode}.json`, {
      headers: {
        "User-Agent": "AllergenLabelGenerator/1.0",
      },
    });

    if (!response.ok) {
      throw new Error(`API request failed with status ${response.status}`);
    }

    const data = await response.json();

    if (data.status !== 1 || !data.product) {
      return {
        barcode,
        found: false,
        product: null,
      };
    }

    const result = {
      barcode,
      found: true,
      product: {
        name: data.product.product_name,
        allergens: extractAllergens(data.product),
        allergenTags: data.product.allergens_tags || [],
        allergensFromIngredients: data.product.allergens_from_ingredients || "",
        ingredients: data.product.ingredients_text || "",
      },
    };

    cache.set(cacheKey, {
      data: result,
      timestamp: Date.now(),
    });

    return result;
  } catch (error) {
    console.error(`Error fetching product ${barcode}:`, error.message);
    return {
      barcode,
      found: false,
      product: null,
      error: error.message,
    };
  }
}

/**
 * Extract and normalize allergens from a product
 * @param {Object} product - Product data from API
 * @returns {Array<string>} List of normalized allergen names
 */
function extractAllergens(product) {
  const allergens = new Set();

  // Extract from allergens_tags (most reliable)
  if (product.allergens_tags && Array.isArray(product.allergens_tags)) {
    for (const tag of product.allergens_tags) {
      const normalized = normalizeAllergenTag(tag);
      if (normalized) {
        allergens.add(normalized);
      }
    }
  }

  // Extract from allergens field
  if (product.allergens) {
    const parsed = parseAllergenString(product.allergens);
    parsed.forEach((a) => allergens.add(a));
  }

  // Extract from allergens_from_ingredients
  if (product.allergens_from_ingredients) {
    const parsed = parseAllergenString(product.allergens_from_ingredients);
    parsed.forEach((a) => allergens.add(a));
  }

  return Array.from(allergens);
}

/**
 * Normalize an allergen tag from Open Food Facts format
 * @param {string} tag - Allergen tag (e.g., "en:gluten", "en:milk")
 * @returns {string|null} Normalized allergen name or null
 */
function normalizeAllergenTag(tag) {
  if (!tag) return null;

  // Remove language prefix (e.g., "en:", "fr:")
  const cleaned = tag
    .replace(/^[a-z]{2}:/, "")
    .toLowerCase()
    .trim();

  // Map common variations to standard names
  const mappings = {
    gluten: "gluten",
    wheat: "gluten",
    milk: "milk",
    dairy: "milk",
    lactose: "milk",
    eggs: "eggs",
    egg: "eggs",
    fish: "fish",
    crustaceans: "crustaceans",
    shellfish: "crustaceans",
    molluscs: "molluscs",
    mollusks: "molluscs",
    peanuts: "peanuts",
    peanut: "peanuts",
    nuts: "tree nuts",
    "tree-nuts": "tree nuts",
    soybeans: "soy",
    soy: "soy",
    soya: "soy",
    "sesame-seeds": "sesame",
    sesame: "sesame",
    celery: "celery",
    mustard: "mustard",
    lupin: "lupin",
    lupine: "lupin",
    "sulphur-dioxide-and-sulphites": "sulphites",
    sulphites: "sulphites",
    sulfites: "sulphites",
  };

  return mappings[cleaned] || cleaned;
}

/**
 * Parse an allergen string into individual allergens
 * @param {string} allergenStr - Allergen string from API
 * @returns {Array<string>} List of allergen names
 */
function parseAllergenString(allergenStr) {
  if (!allergenStr) return [];

  return allergenStr
    .toLowerCase()
    .split(/[,;]/)
    .map((a) => a.trim())
    .map((a) => a.replace(/^[a-z]{2}:/, "")) // Remove language prefix
    .filter((a) => a.length > 0)
    .map((a) => normalizeAllergenTag(a))
    .filter((a) => a !== null);
}

/**
 * Batch search for multiple ingredients
 * @param {Array<string>} ingredients - List of ingredient names
 * @param {Object} options - Search options
 * @returns {Promise<Map>} Map of ingredient to allergen results
 */
export async function batchSearchIngredients(ingredients, options = {}) {
  const { concurrency = 3 } = options;
  const results = new Map();

  // Import p-limit dynamically for concurrency control
  const pLimit = (await import("p-limit")).default;
  const limit = pLimit(concurrency);

  const promises = ingredients.map((ingredient) =>
    limit(async () => {
      const result = await searchIngredient(ingredient, options);
      results.set(ingredient, result);
      return result;
    })
  );

  await Promise.all(promises);
  return results;
}

/**
 * Clear the API cache
 */
export function clearCache() {
  cache.clear();
}

/**
 * Get cache statistics
 */
export function getCacheStats() {
  return {
    size: cache.size,
    keys: Array.from(cache.keys()),
  };
}

export default {
  searchIngredient,
  getProductByBarcode,
  batchSearchIngredients,
  clearCache,
  getCacheStats,
};
