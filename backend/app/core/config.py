from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    app_name: str = "EXCLUSIVE AI"
    database_url: str = "postgresql+psycopg://exclusive:exclusive@localhost:5432/exclusive_ai"
    gemini_api_key: str = ""
    google_client_id: str = ""
    google_client_secret: str = ""
    github_client_id: str = ""
    github_client_secret: str = ""
    allowed_origins: str = "http://localhost:3000"

    class Config:
        env_file = ".env"


settings = Settings()
