/**
 * Test script for the Allergen Label Generator
 * Run with: npm test
 */

import { parseExcelFile, validateRecipes } from "./services/excelParser.js";
import {
  detectAllergensForIngredient,
  processRecipes,
} from "./services/allergenDetector.js";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Test data
const testRecipes = [
  {
    recipe_name: "Margherita Pizza",
    ingredients: [
      "pizza dough",
      "tomato sauce",
      "mozzarella cheese",
      "fresh basil",
      "olive oil",
    ],
  },
  {
    recipe_name: "Caesar Salad",
    ingredients: [
      "romaine lettuce",
      "croutons",
      "parmesan cheese",
      "anchovies",
      "egg yolk",
      "lemon juice",
    ],
  },
  {
    recipe_name: "Pad Thai",
    ingredients: [
      "rice noodles",
      "shrimp",
      "peanuts",
      "egg",
      "fish sauce",
      "bean sprouts",
    ],
  },
];

async function runTests() {
  console.log("🧪 Running Allergen Label Generator Tests\n");
  console.log("=".repeat(60));

  let passed = 0;
  let failed = 0;

  // Test 1: Single ingredient detection (local)
  console.log(
    "\n📋 Test 1: Single Ingredient Detection (Local Knowledge Base)"
  );
  try {
    const result = await detectAllergensForIngredient("mozzarella cheese", {
      useApi: false,
    });
    console.log(`   Ingredient: mozzarella cheese`);
    console.log(`   Allergens found: ${result.allergens.join(", ") || "none"}`);
    console.log(`   Source: ${result.source}`);

    if (result.allergens.includes("milk")) {
      console.log("   ✅ PASSED: Correctly identified milk allergen");
      passed++;
    } else {
      console.log("   ❌ FAILED: Should have identified milk allergen");
      failed++;
    }
  } catch (error) {
    console.log(`   ❌ FAILED: ${error.message}`);
    failed++;
  }

  // Test 2: Safe ingredient detection
  console.log("\n📋 Test 2: Safe Ingredient Detection");
  try {
    const result = await detectAllergensForIngredient("tomato", {
      useApi: false,
    });
    console.log(`   Ingredient: tomato`);
    console.log(`   Allergens found: ${result.allergens.join(", ") || "none"}`);
    console.log(`   Recognized: ${result.recognized}`);

    if (result.recognized && result.allergens.length === 0) {
      console.log("   ✅ PASSED: Correctly identified as allergen-free");
      passed++;
    } else {
      console.log("   ❌ FAILED: Should be recognized as allergen-free");
      failed++;
    }
  } catch (error) {
    console.log(`   ❌ FAILED: ${error.message}`);
    failed++;
  }

  // Test 3: Multiple allergens in one ingredient
  console.log("\n📋 Test 3: Multiple Allergens Detection");
  try {
    const result = await detectAllergensForIngredient("soy sauce", {
      useApi: false,
    });
    console.log(`   Ingredient: soy sauce`);
    console.log(`   Allergens found: ${result.allergens.join(", ") || "none"}`);

    if (
      result.allergens.includes("soy") &&
      result.allergens.includes("gluten")
    ) {
      console.log("   ✅ PASSED: Correctly identified both soy and gluten");
      passed++;
    } else {
      console.log("   ❌ FAILED: Should have identified soy and gluten");
      failed++;
    }
  } catch (error) {
    console.log(`   ❌ FAILED: ${error.message}`);
    failed++;
  }

  // Test 4: Recipe processing
  console.log("\n📋 Test 4: Full Recipe Processing");
  try {
    const results = await processRecipes(testRecipes, { useApi: false });
    console.log(`   Processed ${results.recipes.length} recipes`);

    // Check Margherita Pizza
    const pizza = results.recipes.find(
      (r) => r.recipe_name === "Margherita Pizza"
    );
    if (pizza) {
      console.log(`\n   ${pizza.recipe_name}:`);
      console.log(`     Allergens: ${pizza.allergens.join(", ") || "none"}`);
      console.log(
        `     Flagged: ${
          Object.keys(pizza.flagged_ingredients).join(", ") || "none"
        }`
      );
      console.log(
        `     Unrecognized: ${
          pizza.unrecognized_ingredients.join(", ") || "none"
        }`
      );

      if (
        pizza.allergens.includes("gluten") &&
        pizza.allergens.includes("milk")
      ) {
        console.log("     ✅ PASSED: Pizza allergens correct");
        passed++;
      } else {
        console.log("     ❌ FAILED: Pizza should have gluten and milk");
        failed++;
      }
    }

    // Check Caesar Salad
    const salad = results.recipes.find((r) => r.recipe_name === "Caesar Salad");
    if (salad) {
      console.log(`\n   ${salad.recipe_name}:`);
      console.log(`     Allergens: ${salad.allergens.join(", ") || "none"}`);

      const expectedAllergens = ["gluten", "milk", "fish", "eggs"];
      const hasAll = expectedAllergens.every((a) =>
        salad.allergens.includes(a)
      );

      if (hasAll) {
        console.log("     ✅ PASSED: Caesar salad allergens correct");
        passed++;
      } else {
        console.log(
          `     ❌ FAILED: Should have ${expectedAllergens.join(", ")}`
        );
        failed++;
      }
    }

    // Check Pad Thai
    const padThai = results.recipes.find((r) => r.recipe_name === "Pad Thai");
    if (padThai) {
      console.log(`\n   ${padThai.recipe_name}:`);
      console.log(`     Allergens: ${padThai.allergens.join(", ") || "none"}`);

      if (
        padThai.allergens.includes("crustaceans") &&
        padThai.allergens.includes("peanuts") &&
        padThai.allergens.includes("eggs") &&
        padThai.allergens.includes("fish")
      ) {
        console.log("     ✅ PASSED: Pad Thai allergens correct");
        passed++;
      } else {
        console.log(
          "     ❌ FAILED: Pad Thai should have crustaceans, peanuts, eggs, fish"
        );
        failed++;
      }
    }
  } catch (error) {
    console.log(`   ❌ FAILED: ${error.message}`);
    failed++;
  }

  // Test 5: Recipe validation
  console.log("\n📋 Test 5: Recipe Validation");
  try {
    const invalidRecipes = [
      { recipe_name: "Valid Recipe", ingredients: ["flour", "sugar"] },
      { recipe_name: "", ingredients: ["flour"] }, // Invalid: empty name
      { recipe_name: "No Ingredients", ingredients: [] }, // Invalid: no ingredients
      { ingredients: ["flour"] }, // Invalid: no name
    ];

    const validation = validateRecipes(invalidRecipes);
    console.log(`   Input recipes: ${invalidRecipes.length}`);
    console.log(`   Valid recipes: ${validation.recipes.length}`);
    console.log(`   Errors: ${validation.errors.length}`);

    if (validation.recipes.length === 1 && validation.errors.length === 3) {
      console.log(
        "   ✅ PASSED: Validation correctly identified invalid recipes"
      );
      passed++;
    } else {
      console.log("   ❌ FAILED: Validation should have 1 valid, 3 errors");
      failed++;
    }
  } catch (error) {
    console.log(`   ❌ FAILED: ${error.message}`);
    failed++;
  }

  // Test 6: Excel file parsing (if file exists)
  console.log("\n📋 Test 6: Excel File Parsing");
  const excelPath = path.join(__dirname, "..", "recipes.xlsx");
  if (fs.existsSync(excelPath)) {
    try {
      const recipes = parseExcelFile(excelPath);
      console.log(`   Parsed ${recipes.length} recipes from Excel file`);

      if (
        recipes.length > 0 &&
        recipes[0].recipe_name &&
        recipes[0].ingredients.length > 0
      ) {
        console.log(
          `   First recipe: ${recipes[0].recipe_name} (${recipes[0].ingredients.length} ingredients)`
        );
        console.log("   ✅ PASSED: Excel parsing successful");
        passed++;
      } else {
        console.log("   ❌ FAILED: Parsed recipes are incomplete");
        failed++;
      }
    } catch (error) {
      console.log(`   ❌ FAILED: ${error.message}`);
      failed++;
    }
  } else {
    console.log("   ⏭️  SKIPPED: recipes.xlsx not found");
    console.log("   Run: node scripts/generateSampleExcel.js to create it");
  }

  // Test 7: API Integration (optional, requires network)
  console.log("\n📋 Test 7: Open Food Facts API Integration");
  try {
    const result = await detectAllergensForIngredient("cheddar cheese", {
      useApi: true,
    });
    console.log(`   Ingredient: cheddar cheese`);
    console.log(`   Source: ${result.source}`);
    console.log(`   Allergens: ${result.allergens.join(", ") || "none"}`);

    if (result.recognized) {
      console.log("   ✅ PASSED: API integration working");
      passed++;
    } else {
      console.log("   ⚠️  WARNING: API might be unavailable");
    }
  } catch (error) {
    console.log(`   ⚠️  WARNING: API test failed (${error.message})`);
    console.log("   This might be due to network issues");
  }

  // Test 8: Edge Cases
  console.log("\n📋 Test 8: Edge Case Handling");
  try {
    // Test empty string
    const emptyResult = await detectAllergensForIngredient("", {
      useApi: false,
    });
    const emptyHandled = emptyResult.error || !emptyResult.recognized;

    // Test whitespace only
    const whitespaceResult = await detectAllergensForIngredient("   ", {
      useApi: false,
    });
    const whitespaceHandled =
      whitespaceResult.error || !whitespaceResult.recognized;

    // Test very long string
    const longString = "a".repeat(300);
    const longResult = await detectAllergensForIngredient(longString, {
      useApi: false,
    });
    const longHandled = longResult.normalizedIngredient.length <= 200;

    // Test special characters
    const specialResult = await detectAllergensForIngredient(
      "cheese (cheddar)",
      { useApi: false }
    );
    const specialHandled = specialResult.recognized;

    // Test recipe with whitespace-only ingredients
    const whitespaceRecipe = validateRecipes([
      { recipe_name: "Test", ingredients: ["flour", "  ", "", "sugar"] },
    ]);
    const whitespaceIngredientsHandled =
      whitespaceRecipe.recipes[0]?.ingredients.length === 2;

    if (
      emptyHandled &&
      whitespaceHandled &&
      longHandled &&
      specialHandled &&
      whitespaceIngredientsHandled
    ) {
      console.log("   ✅ PASSED: All edge cases handled correctly");
      console.log("     - Empty string: handled");
      console.log("     - Whitespace only: handled");
      console.log("     - Very long string: truncated");
      console.log("     - Special characters: parsed");
      console.log("     - Whitespace ingredients: filtered");
      passed++;
    } else {
      console.log("   ❌ FAILED: Some edge cases not handled");
      failed++;
    }
  } catch (error) {
    console.log(`   ❌ FAILED: ${error.message}`);
    failed++;
  }

  // Summary
  console.log("\n" + "=".repeat(60));
  console.log(`\n📊 Test Results: ${passed} passed, ${failed} failed`);

  if (failed === 0) {
    console.log("✅ All tests passed!\n");
  } else {
    console.log("❌ Some tests failed. Please review the output above.\n");
    process.exit(1);
  }
}

// Run tests
runTests().catch((error) => {
  console.error("Test runner error:", error);
  process.exit(1);
});
