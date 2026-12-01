# KHEM AI – Database Documentation

\<p align="center">   \<strong>Database Architecture & Schema Documentation\</strong> \</p>

\<p align="center">   PostgreSQL | Supabase | Restaurant Management System \</p>

---

## 1. Overview

**KHEM AI** is an AI-powered restaurant management and automation platform developed as part of the **Digital Egypt Pioneers Initiative (DEPI)**.

This directory contains the database structure documentation for the KHEM AI platform, including its database tables, columns, data types, nullability, and default values.

The database is built using **PostgreSQL** and hosted on **Supabase**.

The database is designed to support restaurant operations, customer management, order processing, inventory tracking, AI assistant interactions, and financial reporting.

---

## 2. Database Technologies

| Technology | Purpose                                   |
| ---------- | ----------------------------------------- |
| PostgreSQL | Relational database management system     |
| Supabase   | Backend platform and database hosting     |
| SQL        | Database queries and operations           |
| JSONB      | Storing structured and flexible JSON data |
| UUID       | Unique record identification              |

---

## 3. Database Overview

The current database contains:

| Metric            |      Count |
| ----------------- | ---------: |
| Total Tables      |         17 |
| Total Columns     |        208 |
| Database Engine   | PostgreSQL |
| Database Platform |   Supabase |
| Schema            |     public |

---

## 4. Database Tables

The database consists of 17 tables organized around the main functional modules of the platform.

| No. | Table Name            | Description                                                        |
| --: | --------------------- | ------------------------------------------------------------------ |
|   1 | `customers`           | Stores customer information and contact details.                   |
|   2 | `menu_items`          | Stores restaurant menu items, categories, and pricing information. |
|   3 | `orders`              | Stores customer orders and order-related information.              |
|   4 | `order_items`         | Stores individual items associated with orders.                    |
|   5 | `ingredients`         | Stores ingredient information and inventory-related details.       |
|   6 | `recipes`             | Stores recipe information.                                         |
|   7 | `inventory_movements` | Tracks inventory movements and stock changes.                      |
|   8 | `admin_users`         | Stores administrative user information.                            |
|   9 | `inventory_status`    | Stores inventory status information.                               |
|  10 | `suppliers`           | Stores supplier information.                                       |
|  11 | `bot_conversations`   | Stores Telegram bot conversation information.                      |
|  12 | `bot_messages`        | Stores messages exchanged within bot conversations.                |
|  13 | `bot_settings`        | Stores configuration settings for the AI assistant and bot.        |
|  14 | `ai_insights_log`     | Stores AI-generated insights and related information.              |
|  15 | `shift_reports`       | Stores restaurant shift reports and operational information.       |
|  16 | `special_offers`      | Stores promotional offers and discount information.                |
|  17 | `operating_expenses`  | Stores restaurant operating expense records.                       |

---

## 5. Database Modules

### Customer Management

- Customer information.
- Contact details.
- Customer-related records.

**Tables:** `customers`

### Order Management

- Order records.
- Order items.
- Order-related information.

**Tables:** `orders`, `order_items`

### Menu Management

- Menu items.
- Categories.
- Pricing and availability information.

**Tables:** `menu_items`

### Inventory Management

- Ingredients.
- Recipes.
- Inventory movements.
- Inventory status.
- Supplier records.

**Tables:** `ingredients`, `recipes`, `inventory_movements`, `inventory_status`, `suppliers`

### AI Assistant & Telegram Integration

- Bot conversations.
- Message history.
- Bot configuration.
- AI insights.

**Tables:** `bot_conversations`, `bot_messages`, `bot_settings`, `ai_insights_log`

### Administration

- Administrative user records.

**Tables:** `admin_users`

### Financial Management & Reporting

- Shift reports.
- Special offers.
- Operating expenses.

**Tables:** `shift_reports`, `special_offers`, `operating_expenses`

---

## 6. Schema Documentation

The file `database_schema_complete.csv` provides a detailed overview of all database tables and their columns.

For each table, it documents:

| Field             | Description                                                |
| ----------------- | ---------------------------------------------------------- |
| `table_name`      | Database table name.                                       |
| `total_columns`   | Total number of columns in the table.                      |
| `columns_details` | Column names, data types, nullability, and default values. |

Each column entry includes:

- Column name.
- PostgreSQL data type.
- Nullable status (`YES` / `NO`).
- Default value, when defined.

---

## 7. Repository Structure

```text
database/
│
├── README.md
└── database_schema_complete.csv
```

---

## 8. Data & Security Notice

This directory contains database structure documentation only.

It does not contain production customer records, order records, passwords, API keys, or database credentials.

The CSV file documents database metadata and does not represent a complete SQL database backup.

---

## 9. Project Information

**Project:** KHEM AI
**Program:** Digital Egypt Pioneers Initiative (DEPI)
**Database:** PostgreSQL
**Backend Platform:** Supabase
**Schema:** public

---

\<p align="center">
&#x20; \<strong>KHEM AI – Intelligent Restaurant Management & Automation\</strong>
\</p>
