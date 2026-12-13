-- =====================================================================
-- Correos automáticos de CateringApp (ejecutar después de schema.sql).
--
-- La base avisa a la Edge Function "notify" (supabase/functions/notify) cuando:
--   * un usuario confirma su correo          -> correo de bienvenida
--   * se crea un pedido                       -> confirmación al cliente + aviso a los admins
--   * el admin cambia el estado de un pedido  -> aviso al cliente
--   * el admin registra un pago               -> comprobante al cliente
-- La función busca los datos en la base y envía el correo por SMTP.
--
-- Ajustes en public.app_settings (no se ven desde el navegador):
--   notify_url     URL de la Edge Function (https://<proyecto>.supabase.co/functions/v1/notify)
--   notify_secret  clave compartida entre la base y la función (se genera sola)
--   admin_emails   correos de los administradores, separados por coma
--   site_url       URL pública de la app (para los enlaces de los correos)
--   smtp_host, smtp_port, smtp_user, mail_from_name   datos del servidor de correo
-- La contraseña SMTP NO va aquí: es el secreto SMTP_PASS de la Edge Function.
-- Idempotente: se puede ejecutar varias veces.
-- =====================================================================

do $$ begin
  if not exists (select from pg_namespace where nspname = 'net') then
    create extension pg_net;
  end if;
end $$;

insert into public.app_settings (key, value)
values ('notify_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (key) do nothing;

-- Registro de correos enviados: evita duplicados y guarda errores.
create table if not exists public.notification_log (
  id bigserial primary key,
  kind text not null,
  ref text not null,
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  unique (kind, ref)
);
alter table public.notification_log enable row level security;
revoke all on public.notification_log from anon, authenticated;

-- Encola el aviso. Nunca hace fallar la operación que lo originó.
create or replace function public.notify_event(p_kind text, p_ref text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_url text := (select value from public.app_settings where key = 'notify_url');
  v_secret text := (select value from public.app_settings where key = 'notify_secret');
begin
  if v_url is null or v_url = '' then return; end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('kind', p_kind, 'ref', p_ref),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', v_secret)
  );
exception when others then
  raise warning 'notify_event(%, %) falló: %', p_kind, p_ref, sqlerrm;
end $$;
revoke all on function public.notify_event(text, text) from public, anon, authenticated;

create or replace function public.on_order_notify()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_event('order_created', new.id::text);
  else
    if new.status is distinct from old.status then
      perform public.notify_event('order_status', new.id::text || ':' || new.status);
    end if;
    if new.amount_paid > old.amount_paid then
      perform public.notify_event('payment', new.id::text || ':' || new.amount_paid);
    end if;
    if new.transfer_reported_at is not null and new.transfer_reported_at is distinct from old.transfer_reported_at then
      perform public.notify_event('transfer_reported',
        new.id::text || ':' || extract(epoch from new.transfer_reported_at)::bigint);
    end if;
  end if;
  return new;
end $$;

drop trigger if exists orders_notify on public.orders;
create trigger orders_notify
  after insert or update of status, amount_paid, transfer_reported_at on public.orders
  for each row execute function public.on_order_notify();

create or replace function public.on_user_welcome()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email_confirmed_at is not null
     and (tg_op = 'INSERT' or old.email_confirmed_at is null) then
    perform public.notify_event('welcome', new.id::text);
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_welcome on auth.users;
create trigger on_auth_user_welcome
  after insert or update of email_confirmed_at on auth.users
  for each row execute function public.on_user_welcome();

-- La Edge Function lee y registra con la clave de servicio (nunca desde el navegador).
grant select on public.app_settings, public.orders to service_role;
grant select, insert, update on public.notification_log to service_role;
grant usage on sequence public.notification_log_id_seq to service_role;

-- Contraseña SMTP guardada cifrada en Supabase Vault (alternativa al secreto
-- SMTP_PASS de la función). Se carga una vez en el SQL Editor, nunca en el repo:
--   select vault.create_secret('<contraseña>', 'smtp_pass');
do $$ begin
  if exists (select from pg_namespace where nspname = 'vault') then
    execute $f$
      create or replace function public.get_smtp_pass()
      returns text language sql stable security definer set search_path = '' as $b$
        select decrypted_secret from vault.decrypted_secrets where name = 'smtp_pass' limit 1;
      $b$;
      revoke all on function public.get_smtp_pass() from public, anon, authenticated;
      grant execute on function public.get_smtp_pass() to service_role;
    $f$;
  end if;
end $$;
