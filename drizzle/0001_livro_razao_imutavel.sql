-- O livro-razão do estoque só aceita inserção: qualquer UPDATE ou DELETE é recusado pelo próprio banco.
CREATE FUNCTION stock_movements_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements é só de inserção (lançamentos não podem ser alterados nem apagados)';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER stock_movements_no_change
  BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION stock_movements_append_only();
