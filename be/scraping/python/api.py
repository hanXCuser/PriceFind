import json
import os
import sys
import time
import urllib.request
import urllib.error
from typing import Any, Dict, List, Optional

from constants import MODEL, PRODUCTS_SCHEMA, SYSTEM_RULES


def _post_json(url: str, payload: Dict[str, Any], api_key: str) -> Dict[str, Any]:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as response:
        return json.loads(response.read().decode("utf-8"))


def _get_retry_after_seconds(err: urllib.error.HTTPError) -> Optional[float]:
    retry_after = err.headers.get("Retry-After")
    if not retry_after:
        return None
    try:
        return float(retry_after)
    except Exception:
        return None


def _build_payload(model: str, page_image_url: str, retailer: str) -> Dict[str, Any]:
    user_prompt = (
        f"Retailer: {retailer}. Extract all grocery deals from this brochure page. "
        "Return only JSON matching the schema."
    )
    return {
        "model": model,
        "messages": [
            {"role": "system", "content": SYSTEM_RULES},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": user_prompt},
                    {"type": "image_url", "image_url": {"url": page_image_url}},
                ],
            },
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {
                "name": "brochure_products",
                "strict": True,
                "schema": PRODUCTS_SCHEMA,
            },
        },
        "temperature": 0,
    }


def _is_placeholder_image_url(url: str) -> bool:
    lowered = (url or "").strip().lower()
    if not lowered:
        return True
    placeholders = [
        "your-image-url",
        "brochure-image.jpg",
        "brochure_page_image.jpg",
        "example.com",
        "placeholder",
    ]
    return any(token in lowered for token in placeholders)


def _normalize_bbox(bbox: Any) -> Optional[Dict[str, float]]:
    if not isinstance(bbox, dict):
        return None

    try:
        x = float(bbox.get("x"))
        y = float(bbox.get("y"))
        width = float(bbox.get("width"))
        height = float(bbox.get("height"))
    except Exception:
        return None

    if width <= 0 or height <= 0:
        return None

    # Clamp normalized coordinates into [0,1]
    x = max(0.0, min(1.0, x))
    y = max(0.0, min(1.0, y))
    width = max(0.0, min(1.0 - x, width))
    height = max(0.0, min(1.0 - y, height))

    if width <= 0 or height <= 0:
        return None

    return {"x": x, "y": y, "width": width, "height": height}


def _parse_products(raw: Dict[str, Any], fallback_image: str) -> List[Dict[str, Any]]:
    choices = raw.get("choices", [])
    if not choices:
        return []

    message = choices[0].get("message", {})
    content = message.get("content")
    if not content:
        return []

    parsed = json.loads(content)
    products = parsed.get("products", [])
    normalized: List[Dict[str, Any]] = []

    for p in products:
        name = (p.get("name") or "").strip()
        if not name:
            continue

        raw_image = (p.get("image_url") or "").strip()
        image_url = raw_image if raw_image and not _is_placeholder_image_url(raw_image) else fallback_image
        image_bbox = _normalize_bbox(p.get("image_bbox"))

        normalized.append(
            {
                "name": name,
                "salePrice": p.get("salePrice"),
                "originalPrice": p.get("originalPrice"),
                "discount": p.get("discount"),
                "unit": p.get("unit"),
                "brand": p.get("brand"),
                "category": p.get("category"),
                "image_url": image_url,
                "page_image_url": fallback_image,
                "image_bbox": image_bbox,
            }
        )

    return normalized


def main() -> int:
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Missing input JSON path"}))
        return 1

    input_path = sys.argv[1]
    with open(input_path, "r", encoding="utf-8") as f:
        payload = json.load(f)

    api_key_env = payload.get("api_key_env", "OPENAI_API_KEY")
    api_key = os.getenv(api_key_env)
    if not api_key:
        print(json.dumps({"error": f"Missing API key env var: {api_key_env}"}))
        return 2

    retailer = payload.get("retailer", "Mauritius supermarket")
    model = payload.get("model") or os.getenv("AI_OCR_MODEL") or MODEL
    pages = payload.get("pages", [])
    max_retries = max(0, int(os.getenv("AI_OCR_MAX_RETRIES", "5")))
    retry_base_seconds = max(0.1, float(os.getenv("AI_OCR_RETRY_BASE_SECONDS", "1.5")))
    page_delay_seconds = max(0.0, float(os.getenv("AI_OCR_PAGE_DELAY_SECONDS", "0.25")))

    all_products: List[Dict[str, Any]] = []

    for index, page in enumerate(pages):
        image_url = page.get("image_url")
        if not image_url:
            continue

        request_payload = _build_payload(model, image_url, retailer)
        attempt = 0
        while True:
            try:
                raw = _post_json("https://api.openai.com/v1/chat/completions", request_payload, api_key)
                all_products.extend(_parse_products(raw, image_url))
                break
            except urllib.error.HTTPError as e:
                is_retriable = e.code == 429 or 500 <= e.code <= 599
                if not is_retriable or attempt >= max_retries:
                    print(
                        f"[ai-vision-ocr] page {index + 1}/{len(pages)} failed permanently "
                        f"(HTTP {e.code}) after {attempt} retries",
                        file=sys.stderr,
                    )
                    break

                retry_after = _get_retry_after_seconds(e)
                backoff = retry_base_seconds * (2 ** attempt)
                sleep_seconds = max(backoff, retry_after or 0.0)
                print(
                    f"[ai-vision-ocr] page {index + 1}/{len(pages)} hit HTTP {e.code}; "
                    f"retrying in {sleep_seconds:.2f}s (attempt {attempt + 1}/{max_retries})",
                    file=sys.stderr,
                )
                time.sleep(sleep_seconds)
                attempt += 1
                continue
            except Exception as e:
                print(
                    f"[ai-vision-ocr] page {index + 1}/{len(pages)} failed: {str(e)}",
                    file=sys.stderr,
                )
                break

        if page_delay_seconds > 0:
            time.sleep(page_delay_seconds)

    deduped: Dict[str, Dict[str, Any]] = {}
    for item in all_products:
        key = item["name"].strip().lower()
        if key and key not in deduped:
            deduped[key] = item

    print(json.dumps({"products": list(deduped.values())}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
