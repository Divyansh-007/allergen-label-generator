/**
 * Script to generate a sample recipes.xlsx file for testing
 * Run with: node scripts/generateSampleExcel.js
 */

import XLSX from "xlsx";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Sample recipes with various allergen scenarios
const sampleRecipes = [
  {
    name: "Margherita Pizza",
    ingredients: [
      "pizza dough",
      "tomato sauce",
      "mozzarella cheese",
      "fresh basil",
      "olive oil",
      "garlic",
      "salt",
    ],
  },
  {
    name: "Caesar Salad",
    ingredients: [
      "romaine lettuce",
      "croutons",
      "parmesan cheese",
      "caesar dressing",
      "anchovies",
      "egg yolk",
      "lemon juice",
      "garlic",
    ],
  },
  {
    name: "Pad Thai",
    ingredients: [
      "rice noodles",
      "shrimp",
      "tofu",
      "peanuts",
      "bean sprouts",
      "green onions",
      "egg",
      "fish sauce",
      "tamarind paste",
      "lime",
    ],
  },
  {
    name: "Chocolate Chip Cookies",
    ingredients: [
      "all-purpose flour",
      "butter",
      "sugar",
      "brown sugar",
      "eggs",
      "vanilla extract",
      "baking soda",
      "salt",
      "chocolate chips",
      "walnuts",
    ],
  },
  {
    name: "Hummus",
    ingredients: [
      "chickpeas",
      "tahini",
      "lemon juice",
      "garlic",
      "olive oil",
      "cumin",
      "salt",
      "paprika",
    ],
  },
  {
    name: "Vegetable Stir Fry",
    ingredients: [
      "broccoli",
      "carrots",
      "bell peppers",
      "snap peas",
      "soy sauce",
      "sesame oil",
      "garlic",
      "ginger",
      "rice",
      "vegetable oil",
    ],
  },
  {
    name: "Shrimp Scampi",
    ingredients: [
      "linguine pasta",
      "shrimp",
      "butter",
      "garlic",
      "white wine",
      "lemon juice",
      "parsley",
      "red pepper flakes",
      "parmesan cheese",
    ],
  },
  {
    name: "Peanut Butter Banana Smoothie",
    ingredients: [
      "banana",
      "peanut butter",
      "almond milk",
      "honey",
      "vanilla extract",
      "ice",
    ],
  },
  {
    name: "Greek Salad",
    ingredients: [
      "cucumber",
      "tomatoes",
      "red onion",
      "kalamata olives",
      "feta cheese",
      "olive oil",
      "oregano",
      "lemon juice",
    ],
  },
  {
    name: "Beef Teriyaki",
    ingredients: [
      "beef sirloin",
      "teriyaki sauce",
      "sesame seeds",
      "green onions",
      "broccoli",
      "rice",
      "vegetable oil",
    ],
  },
];

function generateExcelFile() {
  // Create workbook
  const workbook = XLSX.utils.book_new();

  // Format 1: Single sheet with all recipes (row-based)
  const rowData = [];
  rowData.push(["Recipe Name", "Ingredient"]); // Header

  for (const recipe of sampleRecipes) {
    for (const ingredient of recipe.ingredients) {
      rowData.push([recipe.name, ingredient]);
    }
  }

  const worksheet1 = XLSX.utils.aoa_to_array
    ? XLSX.utils.aoa_to_sheet(rowData)
    : XLSX.utils.aoa_to_sheet(rowData);

  XLSX.utils.book_append_sheet(workbook, worksheet1, "All Recipes");

  // Write to file
  const outputPath = path.join(__dirname, "..", "recipes.xlsx");
  XLSX.writeFile(workbook, outputPath);

  console.log(`✅ Sample Excel file created: ${outputPath}`);
  console.log(`   Contains ${sampleRecipes.length} recipes`);
  console.log("\nRecipes included:");
  sampleRecipes.forEach((r, i) => {
    console.log(`   ${i + 1}. ${r.name} (${r.ingredients.length} ingredients)`);
  });
}

// Also create a multi-sheet version
function generateMultiSheetExcel() {
  const workbook = XLSX.utils.book_new();

  for (const recipe of sampleRecipes) {
    const sheetData = [["Ingredient"]];
    for (const ingredient of recipe.ingredients) {
      sheetData.push([ingredient]);
    }

    const worksheet = XLSX.utils.aoa_to_sheet(sheetData);
    // Sanitize sheet name (max 31 chars, no special chars)
    const sheetName = recipe.name
      .substring(0, 31)
      .replace(/[\\\/\?\*\[\]]/g, "");
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  }

  const outputPath = path.join(__dirname, "..", "recipes-multisheet.xlsx");
  XLSX.writeFile(workbook, outputPath);

  console.log(`\n✅ Multi-sheet Excel file created: ${outputPath}`);
}

// Run
generateExcelFile();
generateMultiSheetExcel();

console.log("\n📝 You can now test the API with these files!");
