/**
 * Allergen Label Generator - Main Server
 * Express server that provides API endpoints for processing recipes
 * and identifying allergens from ingredients
 */

import express from "express";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";
import { parseExcelFile, validateRecipes } from "./services/excelParser.js";
import {
  processRecipes,
  detectAllergensForIngredient,
} from "./services/allergenDetector.js";
import { clearCache, getCacheStats } from "./services/openFoodFactsApi.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Configure multer for file uploads
const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit
  },
  fileFilter: (req, file, cb) => {
    const allowedMimes = [
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.ms-excel",
      "application/octet-stream",
    ];
    const allowedExtensions = [".xlsx", ".xls"];
    const ext = path.extname(file.originalname).toLowerCase();

    if (
      allowedMimes.includes(file.mimetype) ||
      allowedExtensions.includes(ext)
    ) {
      cb(null, true);
    } else {
      cb(
        new Error(
          "Invalid file type. Only Excel files (.xlsx, .xls) are allowed."
        )
      );
    }
  },
});

// Middleware
app.use(express.json({ limit: "5mb" })); // Limit JSON body size
app.use(express.urlencoded({ extended: true, limit: "5mb" }));

// Handle JSON parsing errors
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({
      success: false,
      error: "Invalid JSON",
      message: "Request body contains invalid JSON",
    });
  }
  next(err);
});

// CORS headers for API access
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header(
    "Access-Control-Allow-Headers",
    "Origin, X-Requested-With, Content-Type, Accept"
  );
  res.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }
  next();
});

// ============ API Endpoints ============

/**
 * Health check endpoint
 */
app.get("/health", (req, res) => {
  res.json({
    status: "healthy",
    timestamp: new Date().toISOString(),
    version: "1.0.0",
  });
});

/**
 * API documentation endpoint
 */
app.get("/", (req, res) => {
  res.json({
    name: "Allergen Label Generator API",
    version: "1.0.0",
    description: "Process recipes from Excel files and identify allergens",
    endpoints: {
      "GET /": "API documentation",
      "GET /health": "Health check",
      "POST /api/process-recipes": "Process recipes from Excel file upload",
      "POST /api/process-json": "Process recipes from JSON input",
      "POST /api/check-ingredient": "Check allergens for a single ingredient",
      "GET /api/cache/stats": "Get API cache statistics",
      "POST /api/cache/clear": "Clear API cache",
    },
    usage: {
      "Excel Upload": {
        method: "POST",
        endpoint: "/api/process-recipes",
        contentType: "multipart/form-data",
        body: {
          file: "Excel file (.xlsx or .xls)",
          includeDetails:
            "Optional: true/false to include detailed ingredient analysis",
        },
      },
      "JSON Input": {
        method: "POST",
        endpoint: "/api/process-json",
        contentType: "application/json",
        body: {
          recipes: [
            {
              recipe_name: "Recipe Name",
              ingredients: ["ingredient1", "ingredient2"],
            },
          ],
          options: {
            useApi: true,
            includeDetails: false,
          },
        },
      },
    },
  });
});

/**
 * Process recipes from uploaded Excel file
 * POST /api/process-recipes
 */
app.post("/api/process-recipes", upload.single("file"), async (req, res) => {
  try {
    // Validate file upload
    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: "No file uploaded",
        message: "Please upload an Excel file (.xlsx or .xls)",
      });
    }

    console.log(
      `Processing file: ${req.file.originalname} (${req.file.size} bytes)`
    );

    // Parse Excel file
    let recipes;
    try {
      recipes = parseExcelFile(req.file.buffer);
    } catch (parseError) {
      return res.status(400).json({
        success: false,
        error: "Failed to parse Excel file",
        message: parseError.message,
        suggestion: "Ensure the file is a valid Excel file with recipe data",
      });
    }

    // Validate parsed recipes
    const validation = validateRecipes(recipes);
    if (!validation.valid && validation.recipes.length === 0) {
      return res.status(400).json({
        success: false,
        error: "No valid recipes found",
        message: "The Excel file does not contain valid recipe data",
        validationErrors: validation.errors,
        suggestion:
          "Ensure your Excel file has columns for Recipe Name and Ingredients",
      });
    }

    // Process options from request
    const options = {
      useApi: req.body.useApi !== "false",
      includeDetails: req.body.includeDetails === "true",
      concurrency: parseInt(req.body.concurrency) || 3,
    };

    // Process recipes and detect allergens
    console.log(`Processing ${validation.recipes.length} recipes...`);
    const startTime = Date.now();
    const results = await processRecipes(validation.recipes, options);
    const processingTime = Date.now() - startTime;

    // Build response
    const response = {
      success: true,
      ...results,
      metadata: {
        totalRecipes: validation.recipes.length,
        processingTimeMs: processingTime,
        timestamp: new Date().toISOString(),
      },
    };

    // Include validation warnings if any
    if (validation.errors.length > 0) {
      response.warnings = validation.errors;
    }

    res.json(response);
  } catch (error) {
    console.error("Error processing recipes:", error);
    res.status(500).json({
      success: false,
      error: "Internal server error",
      message: error.message,
    });
  }
});

/**
 * Process recipes from JSON input
 * POST /api/process-json
 */
app.post("/api/process-json", async (req, res) => {
  try {
    const { recipes, options = {} } = req.body;

    // Validate input
    if (!recipes || !Array.isArray(recipes)) {
      return res.status(400).json({
        success: false,
        error: "Invalid input",
        message: 'Request body must contain a "recipes" array',
        example: {
          recipes: [
            {
              recipe_name: "Pasta Carbonara",
              ingredients: [
                "spaghetti",
                "eggs",
                "parmesan cheese",
                "bacon",
                "black pepper",
              ],
            },
          ],
        },
      });
    }

    // Check for excessively large input
    if (recipes.length > 1000) {
      return res.status(400).json({
        success: false,
        error: "Too many recipes",
        message: "Maximum 1000 recipes allowed per request",
      });
    }

    // Validate each recipe
    const validation = validateRecipes(recipes);
    if (!validation.valid && validation.recipes.length === 0) {
      return res.status(400).json({
        success: false,
        error: "No valid recipes found",
        validationErrors: validation.errors,
      });
    }

    // Process recipes
    const processOptions = {
      useApi: options.useApi !== false,
      includeDetails: options.includeDetails === true,
      concurrency: options.concurrency || 3,
    };

    console.log(`Processing ${validation.recipes.length} recipes from JSON...`);
    const startTime = Date.now();
    const results = await processRecipes(validation.recipes, processOptions);
    const processingTime = Date.now() - startTime;

    const response = {
      success: true,
      ...results,
      metadata: {
        totalRecipes: validation.recipes.length,
        processingTimeMs: processingTime,
        timestamp: new Date().toISOString(),
      },
    };

    if (validation.errors.length > 0) {
      response.warnings = validation.errors;
    }

    res.json(response);
  } catch (error) {
    console.error("Error processing JSON recipes:", error);
    res.status(500).json({
      success: false,
      error: "Internal server error",
      message: error.message,
    });
  }
});

/**
 * Check allergens for a single ingredient
 * POST /api/check-ingredient
 */
app.post("/api/check-ingredient", async (req, res) => {
  try {
    const { ingredient, useApi = true } = req.body;

    if (!ingredient || typeof ingredient !== "string") {
      return res.status(400).json({
        success: false,
        error: "Invalid input",
        message: 'Request body must contain an "ingredient" string',
      });
    }

    // Check for whitespace-only strings
    const trimmedIngredient = ingredient.trim();
    if (trimmedIngredient.length === 0) {
      return res.status(400).json({
        success: false,
        error: "Invalid input",
        message: "Ingredient cannot be empty or whitespace only",
      });
    }

    const result = await detectAllergensForIngredient(trimmedIngredient, {
      useApi,
    });

    res.json({
      success: true,
      result,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Error checking ingredient:", error);
    res.status(500).json({
      success: false,
      error: "Internal server error",
      message: error.message,
    });
  }
});

/**
 * Get cache statistics
 * GET /api/cache/stats
 */
app.get("/api/cache/stats", (req, res) => {
  const stats = getCacheStats();
  res.json({
    success: true,
    cache: stats,
  });
});

/**
 * Clear API cache
 * POST /api/cache/clear
 */
app.post("/api/cache/clear", (req, res) => {
  clearCache();
  res.json({
    success: true,
    message: "Cache cleared successfully",
  });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error("Unhandled error:", err);

  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({
        success: false,
        error: "File too large",
        message: "Maximum file size is 10MB",
      });
    }
    return res.status(400).json({
      success: false,
      error: "File upload error",
      message: err.message,
    });
  }

  res.status(500).json({
    success: false,
    error: "Internal server error",
    message: err.message,
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: "Not found",
    message: `Endpoint ${req.method} ${req.path} not found`,
    availableEndpoints: [
      "/",
      "/health",
      "/api/process-recipes",
      "/api/process-json",
      "/api/check-ingredient",
    ],
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════════════════════════╗
║         Allergen Label Generator API Server               ║
╠═══════════════════════════════════════════════════════════╣
║  Server running on: http://localhost:${PORT}                  ║
║  API Documentation: http://localhost:${PORT}/                 ║
║  Health Check:      http://localhost:${PORT}/health           ║
╚═══════════════════════════════════════════════════════════╝
  `);
});

export default app;
