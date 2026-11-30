# KHEM AI – Database Documentation

## Overview

KHEM AI is an AI-powered restaurant management and automation system developed as part of the Digital Egypt Pioneers Initiative (DEPI).

This directory contains the database documentation and schema structure used by the KHEM AI platform.

The database is built using PostgreSQL through Supabase.

## Database Architecture

The database is designed to support the following modules:

### 1. Customer Management
- Customer information.
- Telegram user identification.
- Contact information and delivery addresses.

### 2. Order Management
- Order creation and tracking.
- Order items and quantities.
- Order status management.
- Order confirmation and delivery tracking.

### 3. Menu Management
- Menu items and categories.
- Pricing and availability.
- Preparation time.
- Automatic item availability management.

### 4. Inventory Management
- Ingredients and stock levels.
- Recipes and ingredient requirements.
- Inventory movements.
- Supplier management.
- Low-stock monitoring.

### 5. AI Assistant & Conversations
- Telegram bot conversations.
- Message history.
- Intent detection.
- AI-generated insights.
- Bot configuration and automation settings.

### 6. Offers & Promotions
- Special offers.
- Discount management.
- Promotional codes.
- Automatic offer application.

### 7. Financial Management & Analytics
- Shift reports.
- Revenue tracking.
- Discounts and expenses.
- Food costs and net profit.
- Sales performance analysis.

## Security

The database uses Supabase Row Level Security (RLS) policies to control access to sensitive data.

Administrative operations are restricted through an admin verification function.

## Database Technologies

- PostgreSQL
- Supabase
- SQL
- Row Level Security (RLS)
- JSONB

## Project Structure

```text
database/
├── README.md
├── schema.sql
├── database_schema.md
├── relationships.md
└── rls_policies.sql
```

## Important Note

This repository contains database documentation and schema definitions only.

No production customer data, credentials, API keys, or sensitive information should be committed.
