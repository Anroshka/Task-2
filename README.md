# 🏗️ Task Control Platform

> **ООО «СистемаКонтроля»** — Микросервисная платформа для управления строительными объектами и задачами.

![Status](https://img.shields.io/badge/Status-Production%20Ready-success?style=for-the-badge)
![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)

## 📋 О Проекте

Система разработана в рамках технического задания для автоматизации работы инженеров, менеджеров и руководителей. Архитектура построена на базе независимых микросервисов, объединенных через API Gateway.

### 🎯 Ключевые возможности
*   **Единая точка входа** через API Gateway с защитой (Rate Limiting, CORS).
*   **Безопасность**: JWT Аутентификация, валидация данных (Zod).
*   **Наблюдаемость**: Сквозной `X-Request-ID`, структурное логирование (Pino).
*   **Масштабируемость**: Контейнеризация всех компонентов (Docker).

---

## 🛠️ Технологический Стек

| Компонент | Технология | Описание |
|-----------|------------|----------|
| **Runtime** | ![Node.js](https://img.shields.io/badge/Node.js-18-green?style=flat-square) | Основная платформа выполнения |
| **Database** | ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-15-blue?style=flat-square) | Реляционная база данных |
| **ORM** | ![Prisma](https://img.shields.io/badge/Prisma-ORM-2D3748?style=flat-square) | Работа с базой данных |
| **DevOps** | ![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?style=flat-square) | Оркестрация контейнеров |
| **API Spec** | ![OpenAPI](https://img.shields.io/badge/OpenAPI-3.0-brightgreen?style=flat-square) | Документация интерфейсов |

---

## 🏛️ Архитектура Решения

Система состоит из трех изолированных сервисов и общей базы данных.

```mermaid
graph TD
    subgraph "Docker Network"
        Gateway[🛡️ API Gateway :3000]
        
        subgraph "Microservices"
            Users[👤 Service Users :3001]
            Orders[📦 Service Orders :3002]
        end
        
        DB[(🗄️ PostgreSQL)]
    end

    Client[💻 Client / Postman] -->|HTTP /v1| Gateway
    Gateway -->|Proxy /users| Users
    Gateway -->|Proxy /orders| Orders
    
    Users -->|Prisma| DB
    Orders -->|Prisma| DB
```

---

## 🚀 Запуск Проекта

Для запуска требуется установленный **Docker Desktop**.

1.  **Клонирование и переход в папку:**
    ```bash
    git clone <repo_url>
    cd task-control-platform
    ```

2.  **Запуск одной командой:**
    ```bash
    docker-compose up --build
    ```
    *Система автоматически поднимет базу данных, применит миграции и запустит сервисы.*

---

## ✅ Proof of Work (Демонстрация работы)

Ниже приведен лог реального выполнения сценария тестирования в **PowerShell**.
Сценарий: *Регистрация -> Вход -> Создание заказа -> Проверка списка заказов*.

### 1. Регистрация пользователя
```powershell
PS C:\Users\astec> Invoke-RestMethod -Method Post -Uri "http://localhost:3000/v1/users/register" -ContentType "application/json" -Body '{"email": "newuser@test.com", "password": "password123", "name": "Test User"}'

success data                                       error
------- ----                                       -----
   True @{id=b9486dcf-9d3e-4850-9b4b-73fde2aeeb06}
```

### 2. Авторизация и получение токена
```powershell
PS C:\Users\astec> $response = Invoke-RestMethod -Method Post -Uri "http://localhost:3000/v1/users/login" -ContentType "application/json" -Body '{"email": "newuser@test.com", "password": "password123"}'
PS C:\Users\astec> $token = $response.data.token
PS C:\Users\astec> Write-Host "Токен получен: $token"
Токен получен: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6ImI5NDg2ZGNmLTlkM2UtNDg1MC05YjRiLTczZmRlMmFlZWIwNiIsImVtYWlsIjoibmV3dXNlckB0ZXN0LmNvbSIsInJvbGVzIjpbInVzZXIiXSwiaWF0IjoxNzY1NzIzOTcyLCJleHAiOjE3NjU4MTAzNzJ9.6FTgq1ZdzRffjQPqiBdN4HjTM7Xe_LLPdDovPJWWbac
```

### 3. Создание заказа (с использованием токена)
```powershell
PS C:\Users\astec> Invoke-RestMethod -Method Post -Uri "http://localhost:3000/v1/orders" -Headers @{ Authorization = "Bearer $token" } -ContentType "application/json" -Body '{"items": [{"product": "PC", "quantity": 1}], "total_amount": 1000}'

success data                                       error
------- ----                                       -----
   True @{id=7e5dee1d-b454-4bcb-a3cc-fc4f54bf281b}
```

### 4. Проверка списка заказов
```powershell
PS C:\Users\astec> Invoke-RestMethod -Method Get -Uri "http://localhost:3000/v1/orders" -Headers @{ Authorization = "Bearer $token" }

success data                                                 error
------- ----                                                 -----
   True @{orders=System.Object[]; total=1; page=1; limit=10}
```

---

## 📚 Документация API

Полная спецификация API в формате **OpenAPI 3.0** доступна в файле:
📄 [docs/openapi.yaml](./docs/openapi.yaml)

### Основные Эндпоинты

| Метод | Путь | Описание | Доступ |
|-------|------|----------|--------|
| `POST` | `/v1/users/register` | Регистрация | 🔓 Public |
| `POST` | `/v1/users/login` | Вход (получение JWT) | 🔓 Public |
| `GET` | `/v1/users/me` | Профиль пользователя | 🔒 Bearer Auth |
| `POST` | `/v1/orders` | Создать заказ | 🔒 Bearer Auth |
| `GET` | `/v1/orders` | Мои заказы | 🔒 Bearer Auth |
| `PATCH`| `/v1/orders/:id/status`| Сменить статус заказа | 🔒 Bearer Auth |

---

## 📂 Структура Проекта

```text
/root
  ├── api_gateway/      # Шлюз (Express, Http-Proxy)
  ├── service_users/    # Микросервис пользователей (Prisma, JWT)
  ├── service_orders/   # Микросервис заказов (Prisma, Zod)
  ├── docs/             # Документация (OpenAPI)
  ├── docker-compose.yml # Оркестрация
  └── .env              # Конфигурация
```
