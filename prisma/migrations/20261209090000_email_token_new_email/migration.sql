-- ACC-02: смена email. Токен CHANGE_EMAIL хранит адрес, который нужно
-- подтвердить, чтобы письмо и подтверждение были связаны одной записью.
ALTER TABLE "EmailToken" ADD COLUMN "newEmail" TEXT;
