/**
 * Excel Parser Service
 * Handles reading and parsing recipe data from Excel files
 */

import XLSX from "xlsx";
import fs from "fs";

/**
 * Parse an Excel file containing recipes
 * @param {string|Buffer} input - File path or buffer containing Excel data
 * @returns {Object} Parsed recipes data
 */
export function parseExcelFile(input) {
  let workbook;

  try {
    if (Buffer.isBuffer(input)) {
      workbook = XLSX.read(input, { type: "buffer" });
    } else if (typeof input === "string") {
      if (!fs.existsSync(input)) {
        throw new Error(`File not found: ${input}`);
      }
      const fileBuffer = fs.readFileSync(input);
      workbook = XLSX.read(fileBuffer, { type: "buffer" });
    } else {
      throw new Error("Invalid input: expected file path or buffer");
    }
  } catch (error) {
    if (error.message.includes("File not found")) {
      throw error;
    }
    throw new Error(`Failed to parse Excel file: ${error.message}`);
  }

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error("Excel file contains no sheets");
  }

  return parseWorkbook(workbook);
}

/**
 * Parse the workbook and extract recipes
 * Supports two formats:
 * 1. Single sheet with Recipe Name and Ingredients columns
 * 2. Multiple sheets where each sheet is a recipe
 * @param {Object} workbook - XLSX workbook object
 * @returns {Array} Array of recipe objects
 */
function parseWorkbook(workbook) {
  const recipes = [];

  // First, try to detect the format
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  const firstSheetData = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });

  if (firstSheetData.length === 0) {
    throw new Error("Excel file is empty");
  }

  // Check if it's a single sheet with multiple recipes (has Recipe Name column)
  // Handle case where first row might be empty or contain non-string values
  const headers =
    firstSheetData[0]?.map((h) =>
      h != null ? String(h).toLowerCase().trim() : ""
    ) || [];

  // Skip if headers are all empty
  if (headers.every((h) => h === "")) {
    throw new Error(
      "Excel file has no valid headers. First row should contain column names."
    );
  }

  const hasRecipeColumn = headers.some(
    (h) =>
      h.includes("recipe") ||
      h.includes("name") ||
      h.includes("dish") ||
      h.includes("product")
  );
  const hasIngredientsColumn = headers.some((h) => h.includes("ingredient"));

  if (hasRecipeColumn && hasIngredientsColumn) {
    // Format 1: Single sheet with Recipe Name and Ingredients columns
    return parseSingleSheetFormat(firstSheet, headers);
  } else if (workbook.SheetNames.length > 1 || !hasRecipeColumn) {
    // Format 2: Each sheet is a recipe OR single sheet with just ingredients
    return parseMultiSheetFormat(workbook);
  }

  return recipes;
}

/**
 * Parse single sheet format where recipes are in rows
 * Expected columns: Recipe Name, Ingredients (comma-separated or one per row)
 */
function parseSingleSheetFormat(sheet, headers) {
  const data = XLSX.utils.sheet_to_json(sheet);
  const recipes = new Map();

  // Find the column indices
  const recipeColIndex = headers.findIndex(
    (h) =>
      h.includes("recipe") ||
      h.includes("name") ||
      h.includes("dish") ||
      h.includes("product")
  );
  const ingredientColIndex = headers.findIndex((h) => h.includes("ingredient"));

  // Get actual column names from headers
  const rawHeaders = XLSX.utils.sheet_to_json(sheet, { header: 1 })[0];
  const recipeCol = rawHeaders[recipeColIndex];
  const ingredientCol = rawHeaders[ingredientColIndex];

  for (const row of data) {
    // Handle null/undefined values safely
    const recipeValue = row[recipeCol];
    const ingredientValue = row[ingredientCol];

    // Skip rows with missing data
    if (recipeValue == null || ingredientValue == null) continue;

    const recipeName = String(recipeValue).trim();
    const ingredientStr = String(ingredientValue).trim();

    // Skip empty values
    if (!recipeName || !ingredientStr) continue;

    if (!recipes.has(recipeName)) {
      recipes.set(recipeName, {
        recipe_name: recipeName,
        ingredients: [],
      });
    }

    // Handle comma-separated ingredients or single ingredient
    const ingredients = parseIngredientString(ingredientStr);
    recipes.get(recipeName).ingredients.push(...ingredients);
  }

  // Convert Map to array and deduplicate ingredients
  return Array.from(recipes.values()).map((recipe) => ({
    ...recipe,
    ingredients: [...new Set(recipe.ingredients)],
  }));
}

/**
 * Parse multi-sheet format where each sheet is a recipe
 */
function parseMultiSheetFormat(workbook) {
  const recipes = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const data = XLSX.utils.sheet_to_json(sheet, { header: 1 });

    if (data.length === 0) continue;

    const ingredients = [];

    // Check if first row looks like a header
    const firstRow = data[0];
    const startIndex = isHeaderRow(firstRow) ? 1 : 0;

    for (let i = startIndex; i < data.length; i++) {
      const row = data[i];
      if (!row || row.length === 0) continue;

      // Take the first non-empty cell as the ingredient
      const ingredient = row.find((cell) => cell && String(cell).trim());
      if (ingredient) {
        const parsed = parseIngredientString(String(ingredient));
        ingredients.push(...parsed);
      }
    }

    if (ingredients.length > 0) {
      recipes.push({
        recipe_name: sheetName.trim(),
        ingredients: [...new Set(ingredients)],
      });
    }
  }

  return recipes;
}

/**
 * Check if a row looks like a header row
 */
function isHeaderRow(row) {
  if (!row || row.length === 0) return false;

  const headerKeywords = [
    "ingredient",
    "item",
    "name",
    "quantity",
    "amount",
    "unit",
  ];
  const firstCell = String(row[0] || "")
    .toLowerCase()
    .trim();

  return headerKeywords.some((keyword) => firstCell.includes(keyword));
}

/**
 * Parse an ingredient string, handling various formats
 * @param {string} ingredientStr - Raw ingredient string
 * @returns {Array<string>} Array of cleaned ingredient names
 */
function parseIngredientString(ingredientStr) {
  if (!ingredientStr) return [];

  // Split by common delimiters
  let ingredients = ingredientStr
    .split(/[,;\n]/)
    .map((i) => i.trim())
    .filter((i) => i.length > 0);

  // Clean each ingredient
  return ingredients.map(cleanIngredient).filter((i) => i.length > 0);
}

/**
 * Clean an ingredient string by removing quantities and measurements
 * @param {string} ingredient - Raw ingredient string
 * @returns {string} Cleaned ingredient name
 */
function cleanIngredient(ingredient) {
  if (!ingredient) return "";

  let cleaned = ingredient.toLowerCase().trim();

  // Remove common quantity patterns
  // e.g., "2 cups flour" -> "flour"
  // e.g., "1/2 tsp salt" -> "salt"
  // e.g., "100g butter" -> "butter"
  cleaned = cleaned
    // Remove leading numbers and fractions
    .replace(/^[\d\s\/\.\-]+/, "")
    // Remove measurement units
    .replace(
      /\b(cups?|tbsp|tsp|tablespoons?|teaspoons?|oz|ounces?|lbs?|pounds?|g|grams?|kg|kilograms?|ml|milliliters?|l|liters?|pinch|dash|handful|bunch|cloves?|slices?|pieces?|large|medium|small|whole|half|quarter)\b/gi,
      ""
    )
    // Remove parenthetical notes
    .replace(/\([^)]*\)/g, "")
    // Remove text after "or" (alternatives)
    .replace(/\s+or\s+.*/i, "")
    // Remove text after comma (often notes)
    .replace(/,.*$/, "")
    // Clean up extra whitespace
    .replace(/\s+/g, " ")
    .trim();

  // Remove leading "of" if present
  cleaned = cleaned.replace(/^of\s+/i, "");

  return cleaned;
}

/**
 * Validate the parsed recipes
 * @param {Array} recipes - Array of recipe objects
 * @returns {Object} Validation result with valid recipes and errors
 */
export function validateRecipes(recipes) {
  const validRecipes = [];
  const errors = [];

  if (!Array.isArray(recipes)) {
    return {
      valid: false,
      recipes: [],
      errors: ["Parsed data is not an array"],
    };
  }

  for (let i = 0; i < recipes.length; i++) {
    const recipe = recipes[i];

    if (!recipe.recipe_name || typeof recipe.recipe_name !== "string") {
      errors.push(`Recipe at index ${i} is missing a valid name`);
      continue;
    }

    if (!recipe.ingredients || !Array.isArray(recipe.ingredients)) {
      errors.push(`Recipe "${recipe.recipe_name}" has no ingredients array`);
      continue;
    }

    if (recipe.ingredients.length === 0) {
      errors.push(`Recipe "${recipe.recipe_name}" has no ingredients`);
      continue;
    }

    // Filter out empty/whitespace-only ingredients
    const validIngredients = recipe.ingredients
      .filter((ing) => ing && typeof ing === "string" && ing.trim().length > 0)
      .map((ing) => ing.trim());

    if (validIngredients.length === 0) {
      errors.push(
        `Recipe "${recipe.recipe_name}" has no valid ingredients (all empty or whitespace)`
      );
      continue;
    }

    validRecipes.push({
      ...recipe,
      ingredients: validIngredients,
    });
  }

  return {
    valid: errors.length === 0,
    recipes: validRecipes,
    errors,
  };
}

export default {
  parseExcelFile,
  validateRecipes,
};
