-- =====================================================================
-- CateringApp · esquema de Supabase
-- Se pega completo en Supabase → SQL Editor → Run. Se puede volver a correr:
-- no borra datos (crea lo que falta y reemplaza funciones y reglas).
-- =====================================================================

-- ---------- perfiles (rol de cada usuario) ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  name text,
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now()
);

-- Ajustes privados de la app (correos de admin, URL de notificaciones...).
-- Solo los lee la base y las funciones del servidor: nadie desde el navegador.
create table if not exists public.app_settings (
  key text primary key,
  value text not null
);
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;

-- ¿Este correo está en la lista de administradores (ajuste admin_emails, separados por coma)?
create or replace function public.is_configured_admin(p_email text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(lower(trim(p_email)) = any (
    select lower(trim(x)) from public.app_settings s, unnest(string_to_array(s.value, ',')) x
    where s.key = 'admin_emails'), false);
$$;
revoke all on function public.is_configured_admin(text) from public, anon, authenticated;

-- Crea el perfil al registrarse (el nombre viene de signUp options.data.name).
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'name', ''),
          -- Solo se es admin con el correo ya confirmado: registrarse con el correo de
          -- otro sin confirmarlo no da permisos.
          case when new.email_confirmed_at is not null and public.is_configured_admin(new.email)
               then 'admin' else 'user' end)
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Al confirmar el correo, si está en la lista de administradores pasa a admin.
create or replace function public.handle_user_confirmed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_configured_admin(new.email) then
    update public.profiles set role = 'admin' where id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_confirmed on auth.users;
create trigger on_auth_user_confirmed
  after update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function public.handle_user_confirmed();

-- Perfiles de usuarios que ya existían antes de este script.
insert into public.profiles (id, email, name)
select u.id, u.email, coalesce(u.raw_user_meta_data ->> 'name', '')
from auth.users u
on conflict (id) do nothing;

-- Administradores de la lista que ya tenían su correo confirmado.
update public.profiles p set role = 'admin'
from auth.users u
where u.id = p.id and u.email_confirmed_at is not null
  and public.is_configured_admin(u.email) and p.role <> 'admin';

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- ---------- productos ----------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  description text not null default '',
  price integer not null check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  category text not null default 'Lunch',
  is_vegetarian boolean not null default false,
  is_combo boolean not null default false,
  image_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- menús (lo que el cliente elige) ----------
-- Un menú es un tipo de servicio (desayuno, almuerzo...) con sus productos y
-- las porciones por persona. El precio por persona sale de los productos.
create table if not exists public.menus (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  service_type text not null default 'Lunch'
    check (service_type in ('Breakfast', 'Lunch', 'Dinner', 'CoffeeBreak', 'Cocktail')),
  description text not null default '',
  image_url text,
  min_people integer not null default 1 check (min_people between 1 and 10000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.menu_items (
  menu_id uuid not null references public.menus (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  portions numeric(6, 2) not null default 1 check (portions > 0 and portions <= 20),
  primary key (menu_id, product_id)
);

-- El carrito de productos se reemplazó por el pedido por menú (el carrito vive en el navegador).
drop table if exists public.cart_items;
drop function if exists public.place_order(date, text, text, int);

-- ---------- pedidos ----------
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  user_email text,
  user_name text,
  event_date date not null,
  delivery_time text not null,
  address text not null,
  people_count integer not null,
  items jsonb not null,
  total integer not null,
  status text not null default 'Pending'
    check (status in ('Pending', 'Confirmed', 'InProgress', 'Shipped', 'Delivered', 'Cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Pedido por menú y pagos (abono del 50% + saldo el día de la entrega).
alter table public.orders add column if not exists menu_id uuid references public.menus (id) on delete set null;
alter table public.orders add column if not exists menu_name text;
alter table public.orders add column if not exists service_type text;
alter table public.orders add column if not exists price_per_person integer;
alter table public.orders add column if not exists extras jsonb not null default '[]'::jsonb;
alter table public.orders add column if not exists payment_plan text not null default 'deposit';
alter table public.orders add column if not exists amount_paid integer not null default 0;
do $$ begin
  alter table public.orders add constraint orders_payment_plan_check check (payment_plan in ('deposit', 'full'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.orders add constraint orders_amount_paid_check check (amount_paid between 0 and total);
exception when duplicate_object then null; end $$;
create index if not exists orders_user_id_idx on public.orders (user_id);
create index if not exists orders_event_date_idx on public.orders (event_date);

-- ---------- cupos por horario (solo los usan las funciones) ----------
create table if not exists public.slot_bookings (
  event_date date not null,
  delivery_time text not null,
  count integer not null default 0,
  primary key (event_date, delivery_time)
);
-- Personas ya tomadas en el horario (el cupo se mide por personas, no solo por pedidos).
alter table public.slot_bookings add column if not exists people integer not null default 0;

-- ---------- operación: cupos y garzones (una sola fila, la edita el admin) ----------
create table if not exists public.ops_settings (
  id boolean primary key default true check (id),
  max_orders_per_slot integer not null default 2 check (max_orders_per_slot between 1 and 100),
  max_people_per_slot integer not null default 120 check (max_people_per_slot between 1 and 100000),
  max_people_per_day integer not null default 300 check (max_people_per_day between 1 and 100000),
  waiters_available integer not null default 4 check (waiters_available between 0 and 1000),
  people_per_waiter integer not null default 20 check (people_per_waiter between 1 and 1000),
  waiter_price integer not null default 40000 check (waiter_price between 0 and 100000000),
  updated_at timestamptz not null default now()
);
insert into public.ops_settings (id) values (true) on conflict do nothing;

-- Garzones del pedido: cantidad y precio por garzón al momento de pedir.
alter table public.orders add column if not exists waiters integer not null default 0;
alter table public.orders add column if not exists waiter_price integer not null default 0;
do $$ begin
  alter table public.orders add constraint orders_waiters_check check (waiters between 0 and 1000);
exception when duplicate_object then null; end $$;

-- ---------- recetas: ingredientes por porción de cada producto (para la lista de compras) ----------
create table if not exists public.recipe_items (
  product_id uuid not null references public.products (id) on delete cascade,
  ingredient text not null check (length(trim(ingredient)) between 1 and 80),
  unit text not null check (unit in ('g', 'kg', 'ml', 'l', 'un')),
  quantity numeric(10, 3) not null check (quantity > 0 and quantity <= 100000),
  primary key (product_id, ingredient)
);

-- Los cupos se recalculan desde los pedidos vigentes (corrige los cancelados que no liberaban el horario).
insert into public.slot_bookings (event_date, delivery_time, count, people)
  select event_date, delivery_time, 0, 0 from public.orders group by 1, 2
  on conflict do nothing;
update public.slot_bookings s set
  count = coalesce(o.n, 0),
  people = coalesce(o.people, 0)
from (
  select b.event_date, b.delivery_time, count(o.id) as n, sum(o.people_count) as people
  from public.slot_bookings b
  left join public.orders o
    on o.event_date = b.event_date and o.delivery_time = b.delivery_time and o.status <> 'Cancelled'
  group by 1, 2
) o
where o.event_date = s.event_date and o.delivery_time = s.delivery_time
  and (s.count is distinct from coalesce(o.n, 0) or s.people is distinct from coalesce(o.people, 0));

-- updated_at automático
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products for each row execute function public.touch_updated_at();
drop trigger if exists menus_touch on public.menus;
create trigger menus_touch before update on public.menus for each row execute function public.touch_updated_at();
drop trigger if exists orders_touch on public.orders;
create trigger orders_touch before update on public.orders for each row execute function public.touch_updated_at();

-- =====================================================================
-- Reglas de negocio (iguales a src/shared/rules.js del frontend)
-- =====================================================================
create or replace function public.delivery_slots()
returns text[] language sql immutable as $$
  select array['10:00', '12:00', '14:00', '16:00', '18:00', '20:00'];
$$;

-- Horarios con cupo para una fecha y una cantidad de personas, según ops_settings:
-- máx. de pedidos y de personas por horario, máx. de personas por día y, hoy,
-- 2 h de anticipación. p_people = 1 solo mira si queda algún lugar.
drop function if exists public.available_times(date);
create or replace function public.available_times(p_date date, p_people int default 1)
returns text[] language plpgsql stable security definer set search_path = public as $$
declare
  local_now timestamp := now() at time zone 'America/Santiago';
  today date := local_now::date;
  now_minutes int := extract(hour from local_now)::int * 60 + extract(minute from local_now)::int;
  cfg public.ops_settings;
  result text[] := '{}';
  slot text;
  b public.slot_bookings;
  day_people int;
  need int := greatest(coalesce(p_people, 1), 1);
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para ver los horarios' using errcode = '28000';
  end if;
  if p_date is null or p_date < today then
    return result;
  end if;
  select * into cfg from public.ops_settings;
  select coalesce(sum(people), 0) into day_people from public.slot_bookings where event_date = p_date;
  if day_people + need > cfg.max_people_per_day then
    return result;
  end if;
  foreach slot in array public.delivery_slots() loop
    b := null;
    select * into b from public.slot_bookings where event_date = p_date and delivery_time = slot;
    if coalesce(b.count, 0) >= cfg.max_orders_per_slot then continue; end if;
    if coalesce(b.people, 0) + need > cfg.max_people_per_slot then continue; end if;
    if p_date = today and split_part(slot, ':', 1)::int * 60 + split_part(slot, ':', 2)::int < now_minutes + 120 then
      continue;
    end if;
    result := result || slot;
  end loop;
  return result;
end $$;

-- Garzones que quedan libres en una fecha (los que tiene el equipo menos los ya pedidos ese día).
create or replace function public.waiters_left(p_date date)
returns integer language sql stable security definer set search_path = public as $$
  select greatest(0, (select waiters_available from public.ops_settings)
    - coalesce((select sum(waiters) from public.orders where event_date = p_date and status <> 'Cancelled'), 0))::int;
$$;

-- Precio por persona de un menú: suma de precio × porciones de sus productos (redondeado).
create or replace function public.menu_price_per_person(p_menu_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce(round(sum(p.price * mi.portions))::int, 0)
  from public.menu_items mi join public.products p on p.id = mi.product_id
  where mi.menu_id = p_menu_id;
$$;

-- Crea un pedido por menú en UNA transacción: precios y total desde la base,
-- descuenta el stock de los extras, ocupa el cupo del horario (pedidos y
-- personas) y reserva los garzones del día.
--   p_extras: [{ "productId": uuid, "quantity": int }]  (opcional)
--   p_payment_plan: 'deposit' (50 % ahora y 50 % al entregar) o 'full' (todo ahora)
--   p_waiters: garzones pedidos (0 = sin servicio de garzones)
drop function if exists public.place_menu_order(uuid, int, date, text, text, jsonb, text);
create or replace function public.place_menu_order(
  p_menu_id uuid, p_people_count int, p_event_date date, p_delivery_time text,
  p_address text, p_extras jsonb default '[]'::jsonb, p_payment_plan text default 'deposit',
  p_waiters int default 0
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  profile public.profiles%rowtype;
  menu public.menus%rowtype;
  per_person int;
  menu_lines jsonb;
  extra record;
  extra_lines jsonb := '[]'::jsonb;
  extras_total int := 0;
  extras_requested int;
  order_total int;
  new_order public.orders%rowtype;
  addr text := trim(coalesce(p_address, ''));
  cfg public.ops_settings;
  v_waiters int := coalesce(p_waiters, 0);
  free_waiters int;
begin
  if uid is null then
    raise exception 'Inicia sesión para hacer un pedido' using errcode = '28000';
  end if;
  select * into menu from public.menus where id = p_menu_id and active;
  if not found then raise exception 'Ese menú ya no está disponible'; end if;
  if p_people_count is null or p_people_count < 1 or p_people_count > 10000 then
    raise exception 'Número de personas inválido';
  end if;
  if p_people_count < menu.min_people then
    raise exception 'Este menú es para % personas o más', menu.min_people;
  end if;
  if p_event_date is null then raise exception 'Fecha inválida'; end if;
  if not (p_delivery_time = any (public.delivery_slots())) then raise exception 'Horario inválido'; end if;
  if length(addr) < 5 or length(addr) > 300 then raise exception 'Dirección inválida'; end if;
  if coalesce(p_payment_plan, '') not in ('deposit', 'full') then raise exception 'Forma de pago inválida'; end if;
  if p_extras is null then p_extras := '[]'::jsonb; end if;
  if jsonb_typeof(p_extras) <> 'array' or jsonb_array_length(p_extras) > 30 then
    raise exception 'Extras inválidos';
  end if;
  if v_waiters < 0 or v_waiters > 1000 then raise exception 'Cantidad de garzones inválida'; end if;

  -- Un pedido a la vez por fecha: así dos clientes no toman el mismo cupo ni los mismos garzones.
  perform pg_advisory_xact_lock(hashtext('catering-day:' || p_event_date::text));
  select * into cfg from public.ops_settings;
  if not (p_delivery_time = any (public.available_times(p_event_date, p_people_count))) then
    if p_people_count > cfg.max_people_per_slot then
      raise exception 'Para más de % personas escríbenos y lo coordinamos', cfg.max_people_per_slot;
    end if;
    raise exception 'Ese horario ya no está disponible, elige otro';
  end if;
  if v_waiters > 0 then
    free_waiters := public.waiters_left(p_event_date);
    if v_waiters > free_waiters then
      if free_waiters = 0 then
        raise exception 'Ya no quedan garzones disponibles para esa fecha';
      end if;
      if free_waiters = 1 then
        raise exception 'Para esa fecha queda 1 garzón disponible';
      end if;
      raise exception 'Para esa fecha quedan % garzones disponibles', free_waiters;
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'productId', p.id, 'name', p.name, 'price', p.price,
           'portions', mi.portions, 'imageUrl', p.image_url) order by p.name), '[]'::jsonb)
    into menu_lines
  from public.menu_items mi join public.products p on p.id = mi.product_id
  where mi.menu_id = menu.id;
  if jsonb_array_length(menu_lines) = 0 then raise exception 'Ese menú no tiene productos'; end if;
  per_person := public.menu_price_per_person(menu.id);

  -- Cupo del horario (el bloqueo de la fila evita que dos pedidos tomen el último cupo).
  insert into public.slot_bookings as s (event_date, delivery_time, count, people)
  values (p_event_date, p_delivery_time, 1, p_people_count)
  on conflict (event_date, delivery_time) do update set count = s.count + 1, people = s.people + p_people_count
  where s.count < cfg.max_orders_per_slot and s.people + p_people_count <= cfg.max_people_per_slot;
  if not found then raise exception 'Ese horario se acaba de llenar, elige otro'; end if;

  -- Extras: cantidades sumadas por producto; se bloquean en orden de id.
  select count(distinct e ->> 'productId') into extras_requested from jsonb_array_elements(p_extras) e;
  for extra in
    with req as (
      select (e ->> 'productId')::uuid as product_id, sum((e ->> 'quantity')::int) as quantity
      from jsonb_array_elements(p_extras) e
      group by 1
    )
    select r.quantity, p.id, p.name, p.price, p.stock, p.image_url
    from req r join public.products p on p.id = r.product_id
    order by p.id
    for update of p
  loop
    if extra.quantity is null or extra.quantity < 1 or extra.quantity > 1000 then
      raise exception 'Cantidad inválida para "%"', extra.name;
    end if;
    if extra.stock < extra.quantity then
      raise exception 'No hay stock suficiente de "%"', extra.name;
    end if;
    update public.products set stock = stock - extra.quantity where id = extra.id;
    extra_lines := extra_lines || jsonb_build_object(
      'productId', extra.id, 'name', extra.name, 'price', extra.price,
      'quantity', extra.quantity, 'imageUrl', extra.image_url);
    extras_total := extras_total + extra.price * extra.quantity;
  end loop;
  if jsonb_array_length(extra_lines) <> extras_requested then raise exception 'Un extra ya no existe'; end if;

  order_total := per_person * p_people_count + extras_total + v_waiters * cfg.waiter_price;

  select * into profile from public.profiles where id = uid;
  insert into public.orders (user_id, user_email, user_name, event_date, delivery_time, address, people_count,
                             items, total, menu_id, menu_name, service_type, price_per_person, extras, payment_plan,
                             waiters, waiter_price)
  values (uid, profile.email, profile.name, p_event_date, p_delivery_time, addr, p_people_count,
          menu_lines, order_total, menu.id, menu.name, menu.service_type, per_person, extra_lines, p_payment_plan,
          v_waiters, case when v_waiters > 0 then cfg.waiter_price else 0 end)
  returning * into new_order;

  return jsonb_build_object('id', new_order.id, 'total', new_order.total, 'status', new_order.status,
    'eventDate', new_order.event_date, 'deliveryTime', new_order.delivery_time,
    'paymentPlan', new_order.payment_plan, 'waiters', new_order.waiters,
    'dueNow', case when new_order.payment_plan = 'full' then new_order.total else ceil(new_order.total / 2.0)::int end);
end $$;

-- =====================================================================
-- Seguridad (Row Level Security)
-- =====================================================================
alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.menus enable row level security;
alter table public.menu_items enable row level security;
alter table public.orders enable row level security;
alter table public.slot_bookings enable row level security;

-- Permisos de tabla: lo mínimo; las políticas filtran por fila.
revoke all on public.profiles, public.products, public.menus, public.menu_items, public.orders, public.slot_bookings from anon, authenticated;
grant select on public.products to anon, authenticated;
grant insert, update, delete on public.products to authenticated;
grant select on public.profiles to authenticated;
grant update (name) on public.profiles to authenticated;
grant select on public.menus, public.menu_items to anon, authenticated;
grant insert, update, delete on public.menus, public.menu_items to authenticated;
grant select on public.orders to authenticated;
grant update (status, amount_paid) on public.orders to authenticated;
-- slot_bookings: sin permisos directos (solo place_menu_order / available_times).

revoke all on function public.place_menu_order(uuid, int, date, text, text, jsonb, text, int) from public, anon;
grant execute on function public.place_menu_order(uuid, int, date, text, text, jsonb, text, int) to authenticated;
grant execute on function public.menu_price_per_person(uuid) to anon, authenticated;
revoke all on function public.available_times(date, int) from public, anon;
grant execute on function public.available_times(date, int) to authenticated;
revoke all on function public.waiters_left(date) from public, anon;
grant execute on function public.waiters_left(date) to authenticated;

drop policy if exists "perfil propio o admin" on public.profiles;
create policy "perfil propio o admin" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
drop policy if exists "editar mi nombre" on public.profiles;
create policy "editar mi nombre" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "catálogo público" on public.products;
create policy "catálogo público" on public.products for select to anon, authenticated using (true);
drop policy if exists "admin crea productos" on public.products;
create policy "admin crea productos" on public.products for insert to authenticated with check (public.is_admin());
drop policy if exists "admin edita productos" on public.products;
create policy "admin edita productos" on public.products for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin borra productos" on public.products;
create policy "admin borra productos" on public.products for delete to authenticated using (public.is_admin());

drop policy if exists "menús visibles" on public.menus;
create policy "menús visibles" on public.menus for select to anon, authenticated
  using (active or public.is_admin());
drop policy if exists "admin gestiona menús" on public.menus;
create policy "admin gestiona menús" on public.menus for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "contenido de menús" on public.menu_items;
create policy "contenido de menús" on public.menu_items for select to anon, authenticated using (true);
drop policy if exists "admin gestiona contenido de menús" on public.menu_items;
create policy "admin gestiona contenido de menús" on public.menu_items for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "mis pedidos o admin" on public.orders;
create policy "mis pedidos o admin" on public.orders for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists "admin cambia estado" on public.orders;
-- El admin cambia el estado y registra los pagos (columnas permitidas arriba).
create policy "admin cambia estado" on public.orders for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- =====================================================================
-- Pagos en línea (Mercado Pago) y por transferencia bancaria
-- =====================================================================
-- El cliente avisa que transfirió; el admin lo confirma registrando el pago.
alter table public.orders add column if not exists transfer_reported_at timestamptz;

-- Datos de pago que el admin carga desde el panel (una sola fila). Los datos
-- bancarios los ven los clientes con sesión para poder transferir.
create table if not exists public.payment_settings (
  id boolean primary key default true check (id),
  bank_name text,
  account_type text,
  account_number text,
  holder_name text,
  holder_rut text,
  transfer_email text,
  mercadopago_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.payment_settings (id) values (true) on conflict do nothing;

drop trigger if exists payment_settings_touch on public.payment_settings;
create trigger payment_settings_touch before update on public.payment_settings
  for each row execute function public.touch_updated_at();

-- Pagos recibidos en línea. (provider, external_id) único: el mismo pago de
-- Mercado Pago nunca se suma dos veces aunque llegue el aviso repetido.
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  provider text not null check (provider in ('mercadopago')),
  external_id text not null,
  amount integer not null check (amount > 0),
  created_at timestamptz not null default now(),
  unique (provider, external_id)
);
create index if not exists payments_order_id_idx on public.payments (order_id);

-- Monto a cobrar: 'due' = lo que falta del abono (o el saldo si ya está el
-- abono o eligió pago total); 'all' = todo el saldo. Igual que amountDue() en
-- src/shared/pricing.js.
create or replace function public.order_amount_due(p_total int, p_paid int, p_plan text, p_mode text)
returns int language sql immutable as $$
  select case
    when p_total - p_paid <= 0 then 0
    when p_mode = 'due' and p_plan = 'deposit' and p_paid < ceil(p_total / 2.0)::int
      then ceil(p_total / 2.0)::int - p_paid
    else p_total - p_paid
  end;
$$;

-- Llamada por la Edge Function "payments" (clave de servicio) antes de crear el
-- cobro en Mercado Pago: valida dueño, estado y calcula el monto en la base.
create or replace function public.prepare_online_payment(p_order_id uuid, p_user_id uuid, p_mode text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  v_amount int;
begin
  if p_mode is null or p_mode not in ('due', 'all') then
    raise exception 'Monto a pagar inválido';
  end if;
  if not coalesce((select mercadopago_enabled from public.payment_settings), false) then
    raise exception 'El pago con Mercado Pago no está disponible';
  end if;
  select * into o from public.orders where id = p_order_id;
  if o.id is null or o.user_id is distinct from p_user_id then
    raise exception 'Pedido no encontrado';
  end if;
  if o.status = 'Cancelled' then
    raise exception 'Este pedido está cancelado';
  end if;
  v_amount := public.order_amount_due(o.total, o.amount_paid, o.payment_plan, p_mode);
  if v_amount <= 0 then
    raise exception 'Este pedido ya está pagado';
  end if;
  return jsonb_build_object('orderId', o.id, 'amount', v_amount, 'email', o.user_email,
    'name', o.user_name, 'menuName', o.menu_name, 'total', o.total, 'paid', o.amount_paid);
end $$;

-- Registra un pago aprobado por Mercado Pago (solo la Edge Function). Suma al
-- pedido una sola vez por pago y nunca pasa del total.
create or replace function public.record_online_payment(p_order_id uuid, p_provider text, p_external_id text, p_amount int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_paid int;
begin
  if p_amount is null or p_amount <= 0 then raise exception 'Monto inválido'; end if;
  perform 1 from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pedido no encontrado'; end if;
  insert into public.payments (order_id, provider, external_id, amount)
    values (p_order_id, p_provider, p_external_id, p_amount)
    on conflict (provider, external_id) do nothing
    returning id into v_id;
  if v_id is null then
    select amount_paid into v_paid from public.orders where id = p_order_id;
    return jsonb_build_object('recorded', false, 'amountPaid', v_paid);
  end if;
  update public.orders set amount_paid = least(total, amount_paid + p_amount)
    where id = p_order_id returning amount_paid into v_paid;
  return jsonb_build_object('recorded', true, 'amountPaid', v_paid);
end $$;

-- El cliente avisa que hizo una transferencia (le llega un correo al admin).
create or replace function public.report_transfer(p_order_id uuid)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
begin
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null or o.user_id is distinct from auth.uid() then
    raise exception 'Pedido no encontrado';
  end if;
  if o.status = 'Cancelled' then raise exception 'Este pedido está cancelado'; end if;
  if o.amount_paid >= o.total then raise exception 'Este pedido ya está pagado'; end if;
  update public.orders set transfer_reported_at = now() where id = p_order_id;
  return now();
end $$;

-- Al registrar un pago se limpia el aviso de transferencia (ya se revisó).
create or replace function public.orders_payment_touch()
returns trigger language plpgsql as $$
begin
  if new.amount_paid > old.amount_paid then
    new.transfer_reported_at := null;
  end if;
  return new;
end $$;
drop trigger if exists orders_payment_touch on public.orders;
create trigger orders_payment_touch before update of amount_paid on public.orders
  for each row execute function public.orders_payment_touch();

alter table public.payment_settings enable row level security;
alter table public.payments enable row level security;
revoke all on public.payment_settings, public.payments from anon, authenticated;
grant select on public.payment_settings to authenticated;
grant update (bank_name, account_type, account_number, holder_name, holder_rut, transfer_email, mercadopago_enabled)
  on public.payment_settings to authenticated;
grant select on public.payments to authenticated;

drop policy if exists "datos de pago visibles" on public.payment_settings;
create policy "datos de pago visibles" on public.payment_settings for select to authenticated using (true);
drop policy if exists "admin edita datos de pago" on public.payment_settings;
create policy "admin edita datos de pago" on public.payment_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "mis pagos o admin" on public.payments;
create policy "mis pagos o admin" on public.payments for select to authenticated
  using (public.is_admin() or exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid()));

revoke all on function public.prepare_online_payment(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.record_online_payment(uuid, text, text, int) from public, anon, authenticated;
revoke all on function public.report_transfer(uuid) from public, anon;
grant execute on function public.report_transfer(uuid) to authenticated;
do $$ begin
  if exists (select from pg_roles where rolname = 'service_role') then
    grant execute on function public.prepare_online_payment(uuid, uuid, text) to service_role;
    grant execute on function public.record_online_payment(uuid, text, text, int) to service_role;
  end if;
end $$;

-- =====================================================================
-- Operación: cancelar libera el cupo, hoja del día y recetas
-- =====================================================================
-- Al cancelar un pedido se libera su horario (pedido y personas), sus garzones
-- (se cuentan desde los pedidos vigentes) y vuelve el stock de sus extras.
-- Un pedido cancelado no se reabre: el cliente hace uno nuevo.
create or replace function public.orders_release_on_cancel()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  e jsonb;
begin
  if new.status is not distinct from old.status then
    return new;
  end if;
  if old.status = 'Cancelled' then
    raise exception 'Un pedido cancelado no se puede reabrir: el cliente debe hacer uno nuevo';
  end if;
  if new.status = 'Cancelled' then
    update public.slot_bookings
      set count = greatest(count - 1, 0), people = greatest(people - old.people_count, 0)
      where event_date = old.event_date and delivery_time = old.delivery_time;
    for e in select * from jsonb_array_elements(coalesce(old.extras, '[]'::jsonb)) loop
      update public.products set stock = stock + (e ->> 'quantity')::int where id = (e ->> 'productId')::uuid;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists orders_cancel on public.orders;
create trigger orders_cancel before update of status on public.orders
  for each row execute function public.orders_release_on_cancel();

-- Hoja del día (solo admin): pedidos vigentes de una fecha, personas y garzones
-- por horario, porciones a preparar por plato (menú × personas + extras), lo que
-- falta según el stock actual y, con recetas, la lista de compras.
create or replace function public.day_sheet(p_date date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  cfg public.ops_settings;
  v_orders jsonb;
  v_slots jsonb;
  v_dishes jsonb;
  v_ingredients jsonb;
  v_totals jsonb;
begin
  if not public.is_admin() then
    raise exception 'No tienes permiso para realizar esta acción' using errcode = '42501';
  end if;
  if p_date is null then raise exception 'Fecha inválida'; end if;
  select * into cfg from public.ops_settings;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', o.id, 'deliveryTime', o.delivery_time, 'status', o.status, 'menuName', o.menu_name,
           'serviceType', o.service_type, 'peopleCount', o.people_count, 'waiters', o.waiters,
           'address', o.address, 'userName', o.user_name, 'userEmail', o.user_email,
           'items', o.items, 'extras', o.extras) order by o.delivery_time, o.created_at), '[]'::jsonb),
         jsonb_build_object('orders', count(*), 'people', coalesce(sum(o.people_count), 0),
           'waiters', coalesce(sum(o.waiters), 0))
    into v_orders, v_totals
  from public.orders o where o.event_date = p_date and o.status <> 'Cancelled';

  select coalesce(jsonb_agg(jsonb_build_object('deliveryTime', t.slot, 'orders', coalesce(x.n, 0),
           'people', coalesce(x.people, 0), 'waiters', coalesce(x.waiters, 0)) order by t.slot), '[]'::jsonb)
    into v_slots
  from unnest(public.delivery_slots()) as t(slot)
  left join (
    select delivery_time, count(*) as n, sum(people_count) as people, sum(waiters) as waiters
    from public.orders where event_date = p_date and status <> 'Cancelled' group by 1
  ) x on x.delivery_time = t.slot;

  with o as (
    select * from public.orders where event_date = p_date and status <> 'Cancelled'
  ), menu_need as (
    select (i ->> 'productId')::uuid as product_id, max(i ->> 'name') as name,
           sum((i ->> 'portions')::numeric * o.people_count) as portions
    from o, jsonb_array_elements(o.items) i group by 1
  ), extra_need as (
    select (e ->> 'productId')::uuid as product_id, max(e ->> 'name') as name, sum((e ->> 'quantity')::int) as qty
    from o, jsonb_array_elements(o.extras) e group by 1
  ), dishes as (
    select coalesce(m.product_id, x.product_id) as product_id,
           coalesce(p.name, m.name, x.name) as name,
           ceil(coalesce(m.portions, 0))::int as menu_portions,
           coalesce(x.qty, 0)::int as extra_units,
           p.stock
    from menu_need m
    full join extra_need x on x.product_id = m.product_id
    left join public.products p on p.id = coalesce(m.product_id, x.product_id)
  ), ingredients as (
    select r.ingredient,
           case r.unit when 'g' then 'kg' when 'ml' then 'l' else r.unit end as unit,
           sum(r.quantity * (d.menu_portions + d.extra_units) / case when r.unit in ('g', 'ml') then 1000 else 1 end) as qty
    from dishes d join public.recipe_items r on r.product_id = d.product_id
    group by 1, 2
  )
  select
    (select coalesce(jsonb_agg(jsonb_build_object(
       'productId', d.product_id, 'name', d.name, 'menuPortions', d.menu_portions, 'extraUnits', d.extra_units,
       'total', d.menu_portions + d.extra_units, 'stock', d.stock,
       -- El stock ya descontó los extras al pedir: falta lo del menú que no cubre el stock.
       'missing', case when d.stock is null then null else greatest(d.menu_portions - d.stock, 0) end,
       'hasRecipe', exists (select 1 from public.recipe_items r where r.product_id = d.product_id))
       order by d.name), '[]'::jsonb) from dishes d),
    (select coalesce(jsonb_agg(jsonb_build_object('ingredient', i.ingredient, 'unit', i.unit,
       'quantity', round(i.qty, 2)) order by i.ingredient), '[]'::jsonb) from ingredients i)
    into v_dishes, v_ingredients;

  return jsonb_build_object(
    'date', p_date,
    'totals', v_totals,
    'limits', jsonb_build_object('maxPeoplePerDay', cfg.max_people_per_day, 'maxPeoplePerSlot', cfg.max_people_per_slot,
      'maxOrdersPerSlot', cfg.max_orders_per_slot, 'waitersAvailable', cfg.waiters_available),
    'slots', v_slots,
    'orders', v_orders,
    'dishes', v_dishes,
    'ingredients', v_ingredients);
end $$;

drop trigger if exists ops_settings_touch on public.ops_settings;
create trigger ops_settings_touch before update on public.ops_settings
  for each row execute function public.touch_updated_at();

alter table public.ops_settings enable row level security;
alter table public.recipe_items enable row level security;
revoke all on public.ops_settings, public.recipe_items from anon, authenticated;
-- Los clientes con sesión leen el precio de los garzones y los cupos; solo el admin los cambia.
grant select on public.ops_settings to authenticated;
grant update (max_orders_per_slot, max_people_per_slot, max_people_per_day, waiters_available, people_per_waiter, waiter_price)
  on public.ops_settings to authenticated;
grant select, insert, update, delete on public.recipe_items to authenticated;

drop policy if exists "ajustes de operación visibles" on public.ops_settings;
create policy "ajustes de operación visibles" on public.ops_settings for select to authenticated using (true);
drop policy if exists "admin edita la operación" on public.ops_settings;
create policy "admin edita la operación" on public.ops_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin gestiona recetas" on public.recipe_items;
create policy "admin gestiona recetas" on public.recipe_items for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

revoke all on function public.day_sheet(date) from public, anon;
grant execute on function public.day_sheet(date) to authenticated;
revoke all on function public.orders_release_on_cancel() from public, anon, authenticated;
