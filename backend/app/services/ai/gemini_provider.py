from typing import AsyncIterator
from google import genai
from google.genai import types

from app.core.config import settings
from app.services.ai.base import AIProvider


class GeminiProvider(AIProvider):
    name = "gemini"

    def __init__(self, api_key: str | None = None) -> None:
        key = api_key or settings.gemini_api_key
        if not key:
            raise RuntimeError("GEMINI_API_KEY is not configured")
        self.client = genai.Client(api_key=key)

    async def generate(self, prompt: str, model: str = "gemini-4-hydrogen", system_instruction: str | None = None) -> str:
        config = types.GenerateContentConfig(system_instruction=system_instruction) if system_instruction else None
        response = self.client.models.generate_content(model=model, contents=prompt, config=config)
        return response.text or ""

    async def stream(self, prompt: str, model: str = "gemini-4-hydrogen", system_instruction: str | None = None) -> AsyncIterator[str]:
        config = types.GenerateContentConfig(system_instruction=system_instruction) if system_instruction else None
        for chunk in self.client.models.generate_content_stream(model=model, contents=prompt, config=config):
            if chunk.text:
                yield chunk.text
