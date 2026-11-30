from abc import ABC, abstractmethod
from typing import AsyncIterator


class AIProvider(ABC):
    name: str

    @abstractmethod
    async def generate(self, prompt: str, model: str, system_instruction: str | None = None) -> str:
        raise NotImplementedError

    @abstractmethod
    async def stream(self, prompt: str, model: str, system_instruction: str | None = None) -> AsyncIterator[str]:
        raise NotImplementedError
