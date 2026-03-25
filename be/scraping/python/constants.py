MODEL = "gpt-4.1"

PRODUCTS_SCHEMA = {
    "type": "object",
    "properties": {
        "products": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "salePrice": {"type": ["number", "null"]},
                    "originalPrice": {"type": ["number", "null"]},
                    "discount": {"type": ["number", "null"]},
                    "unit": {"type": ["string", "null"]},
                    "brand": {"type": ["string", "null"]},
                    "category": {"type": ["string", "null"]},
                    "image_url": {"type": ["string", "null"]},
                    "image_bbox": {
                        "type": ["object", "null"],
                        "properties": {
                            "x": {"type": "number"},
                            "y": {"type": "number"},
                            "width": {"type": "number"},
                            "height": {"type": "number"},
                        },
                        "required": ["x", "y", "width", "height"],
                        "additionalProperties": False,
                    },
                },
                "required": [
                    "name",
                    "salePrice",
                    "originalPrice",
                    "discount",
                    "unit",
                    "brand",
                    "category",
                    "image_url",
                    "image_bbox",
                ],
                "additionalProperties": False,
            },
        }
    },
    "required": ["products"],
    "additionalProperties": False,
}

SYSTEM_RULES = """You are a strict grocery-deal extractor for supermarket brochures.
Extract products exactly from brochure images and return STRICT JSON only.
For each product, extract:
- name
- salePrice
- originalPrice (strikethrough or old price if available)
- discount (numeric percentage if present)
- unit
- brand
- category
- image_url
- image_bbox

Rules:
- If a field is missing or unclear, return null for that field.
- Do not invent products.
- Keep product names concise and clean.
- image_url should be the exact input page image URL unless a better direct product image URL is visible.
- image_bbox must be normalized to the full page image in range 0..1 for x,y,width,height.
- image_bbox should tightly bound the specific product pack/visual. If unclear, return null.
"""
