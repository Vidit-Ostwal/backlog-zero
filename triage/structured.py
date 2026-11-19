"""Structured answers from a Claude session that was started without --json-schema.

A session kept open cannot change its schema between turns (an issue report and a PR review have different ones), so the
schema goes into the prompt and the reply is parsed and checked here. A bad reply is sent back to the same session once."""
import json

SCHEMA_ASK = ("\n\nReply with ONE JSON object and nothing else: no prose before or after it and no code fence. It must match "
              "this JSON schema exactly (every required field, no extra fields):\n{schema}\n")


def ask(schema):
    return SCHEMA_ASK.format(schema=json.dumps(schema))


def problems(v, schema, path="report"):
    """A short list of what does not match the part of JSON Schema our schemas use: type, enum, required, properties, items, maxItems."""
    out = []
    if "enum" in schema:
        if v not in schema["enum"]:
            out.append(f"{path} must be one of {schema['enum']}")
        return out
    t = schema.get("type")
    kinds = {"object": dict, "array": list, "string": str, "integer": int, "boolean": bool, "number": (int, float)}
    if t in kinds and not isinstance(v, kinds[t]) or (t == "integer" and isinstance(v, bool)):
        return [f"{path} must be of type {t}"]
    if t == "object":
        props = schema.get("properties", {})
        out += [f"{path}.{k} is missing" for k in schema.get("required", []) if k not in v]
        if schema.get("additionalProperties") is False:
            out += [f"{path}.{k} is not allowed" for k in v if k not in props]
        for k, sub in props.items():
            if k in v:
                out += problems(v[k], sub, f"{path}.{k}")
    elif t == "array":
        if "maxItems" in schema and len(v) > schema["maxItems"]:
            out.append(f"{path} has more than {schema['maxItems']} items")
        for i, x in enumerate(v):
            out += problems(x, schema.get("items", {}), f"{path}[{i}]")
    return out[:8]


def extract(text, schema):
    """The first JSON object in `text` that has the schema's required fields, or None."""
    dec, req = json.JSONDecoder(), set(schema.get("required", []))
    i = text.find("{")
    while i != -1:
        try:
            obj, _ = dec.raw_decode(text, i)
            if isinstance(obj, dict) and req <= obj.keys():
                return obj
        except ValueError:
            pass
        i = text.find("{", i + 1)
    return None
