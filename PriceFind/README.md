# PriceFind (Expo)

PriceFind is a fully functional price comparison mobile app built with Expo.  
It helps users compare prices across three supermarkets in Mauritius:

- Intermart
- Winners
- Super U

The goal is to quickly identify the cheapest product and make grocery shopping more efficient.

## Core Features

- Compare product prices across Intermart, Winners, and Super U.
- Show branch locations on a map.
- Let users create shopping lists (groceries or any custom list).
- Let users mark products as favorites.
- Recommend products based on user preferences using:
  - Content-based filtering
  - Collaborative filtering

## Data and Backend

- Supabase stores product, pricing, and user-related data.
- Product data is extracted from Mauritius catalogues using OCR parsing.
- OCR extraction captures:
  - Product name
  - Sale price
  - Original price (strikethrough price)
  - Discount
- The OCR pipeline is implemented in Python using an API key-based OCR service.
- Extracted results are normalized and exported as JSON for ingestion into Supabase.

## Getting Started

1. Install dependencies:

```bash
npm install
```

2. Start the Expo app:

```bash
npx expo start
```

3. Run backend/scraping services from the `be` workspace as needed for catalogue ingestion and recommendations.
