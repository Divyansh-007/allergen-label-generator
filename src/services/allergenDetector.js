/**
 * Allergen Detection Service
 * Combines local knowledge base with Open Food Facts API
 * to identify allergens in recipe ingredients
 */

import { 
  MAJOR_ALLERGENS, 
  ALLERGEN_ALIASES, 
  INGREDIENT_ALLERGEN_MAP, 
  SAFE_INDICATORS 
} from '../config/allergens.js';
import { searchIngredient, batchSearchIngredients } from './openFoodFactsApi.js';

/**
 * Detect allergens for a single ingredient
 * Uses a multi-tier approach:
 * 1. Check local knowledge base first (fast, reliable)
 * 2. Fall back to Open Food Facts API (comprehensive but slower)
 * 3. Use fuzzy matching for partial matches
 * 
 * @param {string} ingredient - Ingredient name to check
 * @param {Object} options - Detection options
 * @returns {Promise<Object>} Allergen detection result
 */
export async function detectAllergensForIngredient(ingredient, options = {}) {
  const { useApi = true, strictMode = false } = options;

  // Handle null/undefined/empty ingredients
  if (!ingredient || typeof ingredient !== "string") {
    return {
      ingredient: ingredient || "",
      normalizedIngredient: "",
      allergens: [],
      source: null,
      confidence: "none",
      recognized: false,
      error: "Invalid ingredient input",
    };
  }

  // Truncate very long ingredient names (likely malformed data)
  const truncatedIngredient =
    ingredient.length > 200 ? ingredient.substring(0, 200) : ingredient;
  const normalizedIngredient = normalizeIngredient(truncatedIngredient);

  // Skip if normalized ingredient is empty
  if (!normalizedIngredient || normalizedIngredient.length === 0) {
    return {
      ingredient: ingredient,
      normalizedIngredient: "",
      allergens: [],
      source: null,
      confidence: "none",
      recognized: false,
      error: "Ingredient normalized to empty string",
    };
  }

  // Result structure
  const result = {
    ingredient: ingredient,
    normalizedIngredient,
    allergens: [],
    source: null,
    confidence: "none",
    recognized: false,
  };

  // Step 1: Check if it's a known safe ingredient (no allergens)
  if (isSafeIngredient(normalizedIngredient)) {
    result.recognized = true;
    result.source = 'local_safe_list';
    result.confidence = 'high';
    return result;
  }

  // Step 2: Check exact match in local knowledge base
  const localMatch = checkLocalKnowledgeBase(normalizedIngredient);
  if (localMatch.found) {
    result.allergens = localMatch.allergens;
    result.source = 'local_knowledge_base';
    result.confidence = 'high';
    result.recognized = true;
    return result;
  }

  // Step 3: Check for allergen keywords in ingredient name
  const keywordMatch = checkAllergenKeywords(normalizedIngredient);
  if (keywordMatch.found) {
    result.allergens = keywordMatch.allergens;
    result.source = 'keyword_match';
    result.confidence = 'medium';
    result.recognized = true;
    // Continue to API to potentially find more allergens
  }

  // Step 4: Query Open Food Facts API
  if (useApi) {
    const apiResult = await searchIngredient(normalizedIngredient);
    
    if (apiResult.found && apiResult.products.length > 0) {
      // Aggregate allergens from top results
      const apiAllergens = aggregateApiAllergens(apiResult.products, normalizedIngredient);
      
      if (apiAllergens.length > 0) {
        // Merge with any keyword matches
        const mergedAllergens = [...new Set([...result.allergens, ...apiAllergens])];
        result.allergens = mergedAllergens;
        result.source = result.source ? `${result.source}+api` : 'api';
        result.confidence = result.confidence === 'medium' ? 'high' : 'medium';
        result.recognized = true;
        result.apiMatchCount = apiResult.count;
      } else if (!result.recognized) {
        // API found products but no allergens - might be allergen-free
        result.source = 'api_no_allergens';
        result.confidence = 'low';
        result.recognized = true;
      }
    }
  }

  // Step 5: Fuzzy matching as last resort
  if (!result.recognized && !strictMode) {
    const fuzzyMatch = fuzzyMatchIngredient(normalizedIngredient);
    if (fuzzyMatch.found) {
      result.allergens = fuzzyMatch.allergens;
      result.source = 'fuzzy_match';
      result.confidence = 'low';
      result.recognized = true;
      result.matchedTo = fuzzyMatch.matchedIngredient;
    }
  }

  return result;
}

/**
 * Detect allergens for all ingredients in a recipe
 * @param {Object} recipe - Recipe object with name and ingredients
 * @param {Object} options - Detection options
 * @returns {Promise<Object>} Complete allergen analysis for the recipe
 */
export async function detectAllergensForRecipe(recipe, options = {}) {
  const { useApi = true, concurrency = 3 } = options;
  
  const result = {
    recipe_name: recipe.recipe_name,
    allergens: [],
    flagged_ingredients: {},
    unrecognized_ingredients: [],
    ingredient_details: [],
    message: ''
  };

  if (!recipe.ingredients || recipe.ingredients.length === 0) {
    result.message = 'No ingredients provided.';
    return result;
  }

  // Process all ingredients
  const ingredientResults = [];
  
  // First pass: check local knowledge base (fast)
  const localResults = new Map();
  const needsApiLookup = [];
  
  for (const ingredient of recipe.ingredients) {
    const localResult = await detectAllergensForIngredient(ingredient, { useApi: false });
    localResults.set(ingredient, localResult);
    
    if (!localResult.recognized || localResult.confidence === 'low') {
      needsApiLookup.push(ingredient);
    }
  }

  // Second pass: batch API lookup for unrecognized ingredients
  if (useApi && needsApiLookup.length > 0) {
    const apiResults = await batchSearchIngredients(needsApiLookup, { concurrency });
    
    for (const ingredient of needsApiLookup) {
      const apiResult = apiResults.get(ingredient);
      const localResult = localResults.get(ingredient);
      
      if (apiResult && apiResult.found && apiResult.products.length > 0) {
        const apiAllergens = aggregateApiAllergens(apiResult.products, normalizeIngredient(ingredient));
        
        if (apiAllergens.length > 0 || localResult.allergens.length > 0) {
          localResult.allergens = [...new Set([...localResult.allergens, ...apiAllergens])];
          localResult.source = localResult.source ? `${localResult.source}+api` : 'api';
          localResult.confidence = 'medium';
          localResult.recognized = true;
        } else {
          // Found in API but no allergens
          localResult.recognized = true;
          localResult.confidence = 'low';
          localResult.source = 'api_no_allergens';
        }
      }
    }
  }

  // Compile results
  const allAllergens = new Set();
  
  for (const [ingredient, detection] of localResults) {
    ingredientResults.push(detection);
    
    if (!detection.recognized) {
      result.unrecognized_ingredients.push(ingredient);
    } else if (detection.allergens.length > 0) {
      result.flagged_ingredients[ingredient] = detection.allergens;
      detection.allergens.forEach(a => allAllergens.add(a));
    }
  }

  result.allergens = Array.from(allAllergens).sort();
  result.ingredient_details = ingredientResults;

  // Generate message
  if (result.unrecognized_ingredients.length > 0) {
    result.message = `Some ingredients were not recognized: ${result.unrecognized_ingredients.join(', ')}. Manual verification recommended.`;
  } else if (result.allergens.length === 0) {
    result.message = 'No allergens detected. Verify ingredients for accuracy.';
  } else {
    result.message = 'Processed successfully.';
  }

  return result;
}

/**
 * Process multiple recipes
 * @param {Array} recipes - Array of recipe objects
 * @param {Object} options - Processing options
 * @returns {Promise<Object>} Results for all recipes
 */
export async function processRecipes(recipes, options = {}) {
  const results = [];
  
  for (const recipe of recipes) {
    const recipeResult = await detectAllergensForRecipe(recipe, options);
    
    // Clean up the result for output (remove detailed info unless requested)
    const cleanResult = {
      recipe_name: recipeResult.recipe_name,
      allergens: recipeResult.allergens,
      flagged_ingredients: recipeResult.flagged_ingredients,
      unrecognized_ingredients: recipeResult.unrecognized_ingredients,
      message: recipeResult.message
    };
    
    if (options.includeDetails) {
      cleanResult.ingredient_details = recipeResult.ingredient_details;
    }
    
    results.push(cleanResult);
  }

  return { recipes: results };
}

// ============ Helper Functions ============

/**
 * Normalize an ingredient name for matching
 */
function normalizeIngredient(ingredient) {
  return ingredient
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
    // Remove common descriptors
    .replace(/\b(fresh|dried|frozen|canned|organic|raw|cooked|chopped|diced|minced|sliced|grated|shredded|crushed|ground|whole|extra|virgin|pure|natural|unsweetened|sweetened|salted|unsalted|low-fat|fat-free|reduced|light)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Check if ingredient is in the safe list (no allergens)
 */
function isSafeIngredient(ingredient) {
  const normalized = ingredient.toLowerCase().trim();
  
  // Exact match
  if (SAFE_INDICATORS.includes(normalized)) {
    return true;
  }
  
  // Check if any safe indicator is contained in the ingredient
  for (const safe of SAFE_INDICATORS) {
    if (normalized === safe || normalized.includes(safe)) {
      // Make sure it's not a false positive (e.g., "peanut oil" contains "oil")
      const allergenCheck = checkAllergenKeywords(normalized);
      if (!allergenCheck.found) {
        return true;
      }
    }
  }
  
  return false;
}

/**
 * Check local knowledge base for ingredient allergens
 */
function checkLocalKnowledgeBase(ingredient) {
  const normalized = ingredient.toLowerCase().trim();
  
  // Exact match
  if (INGREDIENT_ALLERGEN_MAP[normalized]) {
    return {
      found: true,
      allergens: [...INGREDIENT_ALLERGEN_MAP[normalized]]
    };
  }
  
  // Check for partial matches (e.g., "sharp cheddar cheese" should match "cheddar cheese")
  for (const [key, allergens] of Object.entries(INGREDIENT_ALLERGEN_MAP)) {
    if (normalized.includes(key) || key.includes(normalized)) {
      return {
        found: true,
        allergens: [...allergens]
      };
    }
  }
  
  return { found: false, allergens: [] };
}

/**
 * Check for allergen keywords in ingredient name
 */
function checkAllergenKeywords(ingredient) {
  const normalized = ingredient.toLowerCase();
  const foundAllergens = new Set();
  
  // Check direct allergen names
  for (const allergen of MAJOR_ALLERGENS) {
    if (normalized.includes(allergen.toLowerCase())) {
      foundAllergens.add(allergen);
    }
  }
  
  // Check allergen aliases
  for (const [alias, allergen] of Object.entries(ALLERGEN_ALIASES)) {
    if (normalized.includes(alias.toLowerCase())) {
      foundAllergens.add(allergen);
    }
  }
  
  return {
    found: foundAllergens.size > 0,
    allergens: Array.from(foundAllergens)
  };
}

/**
 * Aggregate allergens from API results with relevance scoring
 */
function aggregateApiAllergens(products, searchTerm) {
  const allergenScores = new Map();
  
  for (const product of products) {
    // Calculate relevance score based on product name match
    const relevance = calculateRelevance(product.name, searchTerm);
    
    for (const allergen of product.allergens) {
      // Only count recognized major allergens
      const normalizedAllergen = normalizeAllergenName(allergen);
      if (normalizedAllergen) {
        const currentScore = allergenScores.get(normalizedAllergen) || 0;
        allergenScores.set(normalizedAllergen, currentScore + relevance);
      }
    }
  }
  
  // Return allergens that appear in multiple products or with high relevance
  const threshold = products.length > 1 ? 0.5 : 0.3;
  const maxScore = Math.max(...allergenScores.values(), 1);
  
  return Array.from(allergenScores.entries())
    .filter(([_, score]) => score / maxScore >= threshold)
    .map(([allergen]) => allergen);
}

/**
 * Normalize allergen name to standard form, return null if not a recognized allergen
 */
function normalizeAllergenName(allergen) {
  if (!allergen) return null;
  
  const normalized = allergen.toLowerCase().trim();
  
  // Check if it's already a major allergen
  if (MAJOR_ALLERGENS.includes(normalized)) {
    return normalized;
  }
  
  // Check aliases
  if (ALLERGEN_ALIASES[normalized]) {
    return ALLERGEN_ALIASES[normalized];
  }
  
  // Check if any major allergen is contained in the name
  for (const major of MAJOR_ALLERGENS) {
    if (normalized.includes(major) || major.includes(normalized)) {
      return major;
    }
  }
  
  // Not a recognized major allergen
  return null;
}

/**
 * Calculate relevance score between product name and search term
 */
function calculateRelevance(productName, searchTerm) {
  if (!productName) return 0.1;
  
  const name = productName.toLowerCase();
  const term = searchTerm.toLowerCase();
  
  // Exact match
  if (name === term) return 1.0;
  
  // Contains the search term
  if (name.includes(term)) return 0.8;
  
  // Search term contains product name
  if (term.includes(name)) return 0.6;
  
  // Word overlap
  const nameWords = new Set(name.split(/\s+/));
  const termWords = term.split(/\s+/);
  const overlap = termWords.filter(w => nameWords.has(w)).length;
  
  if (overlap > 0) {
    return 0.4 + (overlap / termWords.length) * 0.3;
  }
  
  return 0.2;
}

/**
 * Fuzzy match ingredient against known ingredients
 */
function fuzzyMatchIngredient(ingredient) {
  const normalized = ingredient.toLowerCase().trim();
  const words = normalized.split(/\s+/);
  
  let bestMatch = null;
  let bestScore = 0;
  
  for (const [knownIngredient, allergens] of Object.entries(INGREDIENT_ALLERGEN_MAP)) {
    const knownWords = knownIngredient.split(/\s+/);
    
    // Calculate word overlap score
    let matchingWords = 0;
    for (const word of words) {
      if (knownWords.some(kw => kw.includes(word) || word.includes(kw))) {
        matchingWords++;
      }
    }
    
    const score = matchingWords / Math.max(words.length, knownWords.length);
    
    if (score > bestScore && score >= 0.5) {
      bestScore = score;
      bestMatch = {
        found: true,
        allergens: [...allergens],
        matchedIngredient: knownIngredient,
        confidence: score
      };
    }
  }
  
  return bestMatch || { found: false, allergens: [] };
}

export default {
  detectAllergensForIngredient,
  detectAllergensForRecipe,
  processRecipes
};

