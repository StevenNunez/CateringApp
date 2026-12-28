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

-- Vajilla y manteles propios: después del evento hay que ir a retirarlos.
alter table public.products add column if not exists returnable boolean not null default false;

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
-- Para el día del servicio: a quién llamar y qué tener en cuenta.
alter table public.orders add column if not exists contact_phone text;
alter table public.orders add column if not exists notes text;
do $$ begin
  alter table public.orders add constraint orders_contact_phone_check check (length(contact_phone) <= 30);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.orders add constraint orders_notes_check check (length(notes) <= 500);
exception when duplicate_object then null; end $$;
-- Lo que anota el admin para el servicio: minutos de viaje (para saber a qué
-- hora salir) y el retiro de vajilla/manteles (null = pendiente).
alter table public.orders add column if not exists travel_minutes integer;
alter table public.orders add column if not exists pickup_status text;
alter table public.orders add column if not exists pickup_notes text;
alter table public.orders add column if not exists loss_charge integer not null default 0;
do $$ begin
  alter table public.orders add constraint orders_travel_minutes_check check (travel_minutes between 0 and 600);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.orders add constraint orders_pickup_status_check check (pickup_status in ('done', 'missing'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.orders add constraint orders_pickup_notes_check check (length(pickup_notes) <= 300);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.orders add constraint orders_loss_charge_check check (loss_charge between 0 and 100000000);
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

-- Horarios con cupo para una fecha y un número de personas: máx. 2 pedidos por
-- horario, máx. de personas por horario (si está fijado) y, hoy, 2 h de anticipación.
drop function if exists public.available_times(date);
create or replace function public.available_times(p_date date, p_people int default 1)
returns text[] language plpgsql stable security definer set search_path = public as $$
declare
  local_now timestamp := now() at time zone 'America/Santiago';
  today date := local_now::date;
  now_minutes int := extract(hour from local_now)::int * 60 + extract(minute from local_now)::int;
  result text[] := '{}';
  slot text;
  taken int;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para ver los horarios' using errcode = '28000';
  end if;
  if p_date is null or p_date < today then
    return result;
  end if;
  -- Día lleno: ya se llegó al máximo de personas que la cocina puede atender.
  if public.day_people_left(p_date) = 0 then
    return result;
  end if;
  foreach slot in array public.delivery_slots() loop
    select count into taken from public.slot_bookings where event_date = p_date and delivery_time = slot;
    if coalesce(taken, 0) >= 2 then continue; end if;
    -- El pedido completo tiene que caber en el horario.
    if coalesce(public.slot_people_left(p_date, slot), 2147483647) < greatest(coalesce(p_people, 1), 1) then
      continue;
    end if;
    if p_date = today and split_part(slot, ':', 1)::int * 60 + split_part(slot, ':', 2)::int < now_minutes + 120 then
      continue;
    end if;
    result := result || slot;
  end loop;
  return result;
end $$;

-- Precio por persona de un menú: suma de precio × porciones de sus productos (redondeado).
create or replace function public.menu_price_per_person(p_menu_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce(round(sum(p.price * mi.portions))::int, 0)
  from public.menu_items mi join public.products p on p.id = mi.product_id
  where mi.menu_id = p_menu_id;
$$;

-- Precio y mínimo de personas de un "menú a tu medida" (lo arma el cliente).
create or replace function public.custom_menu_min_people() returns int language sql immutable as $$ select 10 $$;

-- Crea el pedido en UNA transacción (lo usan place_menu_order y place_custom_order;
-- nadie lo llama directo): valida, ocupa el cupo del horario, cobra y descuenta
-- los extras y guarda el pedido con su total.
--   p_extras: [{ "productId": uuid, "quantity": int }]
--   Garzones ('Service'), vajilla por persona ('Tableware') y montaje ('Rental')
--   no usan stock. La vajilla es la forma de servir: una sola por pedido y su
--   cantidad es siempre el número de personas.
--   p_contact_phone: obligatorio (8 a 15 dígitos). p_notes: indicaciones, opcional.
drop function if exists public.create_order_internal(uuid, uuid, text, text, jsonb, int, int, date, text, text, jsonb, text);
create or replace function public.create_order_internal(
  p_uid uuid, p_menu_id uuid, p_menu_name text, p_service_type text, p_lines jsonb, p_per_person int,
  p_people_count int, p_event_date date, p_delivery_time text, p_address text, p_extras jsonb, p_payment_plan text,
  p_contact_phone text, p_notes text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  profile public.profiles%rowtype;
  extra record;
  extra_lines jsonb := '[]'::jsonb;
  extras_total int := 0;
  extras_requested int;
  tableware_count int := 0;
  qty int;
  order_total int;
  new_order public.orders%rowtype;
  addr text := trim(coalesce(p_address, ''));
  phone text := trim(coalesce(p_contact_phone, ''));
  note text := nullif(trim(coalesce(p_notes, '')), '');
  day_left int;
  slot_left int;
begin
  if length(regexp_replace(phone, '\D', '', 'g')) not between 8 and 15 or length(phone) > 30 then
    raise exception 'Escribe un teléfono de contacto válido (ej: +56 9 1234 5678)';
  end if;
  if length(note) > 500 then raise exception 'Las indicaciones pueden tener hasta 500 caracteres'; end if;
  if p_people_count is null or p_people_count < 1 or p_people_count > 10000 then
    raise exception 'Número de personas inválido';
  end if;
  if p_event_date is null then raise exception 'Fecha inválida'; end if;
  if not (p_delivery_time = any (public.delivery_slots())) then raise exception 'Horario inválido'; end if;
  if length(addr) < 5 or length(addr) > 300 then raise exception 'Dirección inválida'; end if;
  if coalesce(p_payment_plan, '') not in ('deposit', 'full') then raise exception 'Forma de pago inválida'; end if;
  if p_extras is null then p_extras := '[]'::jsonb; end if;
  if jsonb_typeof(p_extras) <> 'array' or jsonb_array_length(p_extras) > 30 then
    raise exception 'Extras inválidos';
  end if;
  if not (p_delivery_time = any (public.available_times(p_event_date, p_people_count))) then
    if public.day_people_left(p_event_date) = 0 then
      raise exception 'Ese día ya está completo. Elige otra fecha.';
    end if;
    slot_left := public.slot_people_left(p_event_date, p_delivery_time);
    if slot_left is not null and p_people_count > slot_left then
      if slot_left = (select max_people_per_slot from public.cost_settings where id) then
        raise exception 'Cada horario recibe hasta % personas. Escríbenos para coordinar un evento más grande.', slot_left;
      elsif slot_left > 0 then
        raise exception 'A esa hora solo podemos atender % personas más. Elige otro horario.', slot_left;
      end if;
    end if;
    raise exception 'Ese horario ya no está disponible, elige otro';
  end if;

  -- Cupo del horario (el bloqueo de la fila evita que dos pedidos tomen el último cupo).
  insert into public.slot_bookings as s (event_date, delivery_time, count)
  values (p_event_date, p_delivery_time, 1)
  on conflict (event_date, delivery_time) do update set count = s.count + 1
  where s.count < 2;
  if not found then raise exception 'Ese horario se acaba de llenar, elige otro'; end if;
  -- Personas por horario: la fila del horario quedó bloqueada arriba, así que
  -- dos pedidos a la misma hora se revisan uno después del otro.
  slot_left := public.slot_people_left(p_event_date, p_delivery_time);
  if slot_left is not null and p_people_count > slot_left then
    raise exception 'Ese horario se acaba de llenar, elige otro';
  end if;

  -- Máximo de personas por día (Panel → Agenda → Ajustes). El bloqueo por
  -- fecha evita que dos pedidos simultáneos pasen el límite.
  perform pg_advisory_xact_lock(hashtext('catering-day'), p_event_date - date '2000-01-01');
  day_left := public.day_people_left(p_event_date);
  if day_left is not null and p_people_count > day_left then
    if day_left = 0 then
      raise exception 'Ese día ya está completo. Elige otra fecha.';
    end if;
    raise exception 'Ese día solo podemos atender % personas más. Elige otra fecha o menos personas.', day_left;
  end if;

  -- Extras: cantidades sumadas por producto; se bloquean en orden de id.
  select count(distinct e ->> 'productId') into extras_requested from jsonb_array_elements(p_extras) e;
  for extra in
    with req as (
      select (e ->> 'productId')::uuid as product_id, sum((e ->> 'quantity')::int) as quantity
      from jsonb_array_elements(p_extras) e
      group by 1
    )
    select r.quantity, p.id, p.name, p.price, p.stock, p.image_url, p.category
    from req r join public.products p on p.id = r.product_id
    order by p.id
    for update of p
  loop
    qty := extra.quantity;
    if extra.category = 'Tableware' and qty >= 1 then
      tableware_count := tableware_count + 1;
      if tableware_count > 1 then raise exception 'Elige una sola forma de servir (vajilla)'; end if;
      qty := p_people_count; -- se cobra por cada persona
    elsif qty is null or qty < 1 or qty > 1000
       or (extra.category = 'Service' and qty > 100) then
      raise exception 'Cantidad inválida para "%"', extra.name;
    end if;
    if extra.category not in ('Service', 'Tableware', 'Rental') then
      if extra.stock < qty then
        raise exception 'No hay stock suficiente de "%"', extra.name;
      end if;
      update public.products set stock = stock - qty where id = extra.id;
    end if;
    extra_lines := extra_lines || jsonb_build_object(
      'productId', extra.id, 'name', extra.name, 'price', extra.price,
      'quantity', qty, 'imageUrl', extra.image_url, 'category', extra.category);
    extras_total := extras_total + extra.price * qty;
  end loop;
  if jsonb_array_length(extra_lines) <> extras_requested then raise exception 'Un extra ya no existe'; end if;

  order_total := p_per_person * p_people_count + extras_total;

  select * into profile from public.profiles where id = p_uid;
  insert into public.orders (user_id, user_email, user_name, event_date, delivery_time, address, people_count,
                             items, total, menu_id, menu_name, service_type, price_per_person, extras, payment_plan,
                             contact_phone, notes)
  values (p_uid, profile.email, profile.name, p_event_date, p_delivery_time, addr, p_people_count,
          p_lines, order_total, p_menu_id, p_menu_name, p_service_type, p_per_person, extra_lines, p_payment_plan,
          phone, note)
  returning * into new_order;

  return jsonb_build_object('id', new_order.id, 'total', new_order.total, 'status', new_order.status,
    'eventDate', new_order.event_date, 'deliveryTime', new_order.delivery_time,
    'paymentPlan', new_order.payment_plan,
    'dueNow', case when new_order.payment_plan = 'full' then new_order.total else ceil(new_order.total / 2.0)::int end);
end $$;

-- Quién puede pedir: un cliente con sesión. Los administradores no hacen pedidos.
create or replace function public.require_customer()
returns uuid language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para hacer un pedido' using errcode = '28000';
  end if;
  if public.is_admin() then
    raise exception 'Los administradores no hacen pedidos. Usa una cuenta de cliente.';
  end if;
  return auth.uid();
end $$;

-- Pedido de un menú de la carta.
--   p_payment_plan: 'deposit' (50 % ahora y 50 % al entregar) o 'full' (todo ahora)
drop function if exists public.place_menu_order(uuid, int, date, text, text, jsonb, text);
create or replace function public.place_menu_order(
  p_menu_id uuid, p_people_count int, p_event_date date, p_delivery_time text,
  p_address text, p_extras jsonb default '[]'::jsonb, p_payment_plan text default 'deposit',
  p_contact_phone text default null, p_notes text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := public.require_customer();
  menu public.menus%rowtype;
  menu_lines jsonb;
begin
  select * into menu from public.menus where id = p_menu_id and active;
  if not found then raise exception 'Ese menú ya no está disponible'; end if;
  if p_people_count is null or p_people_count < 1 or p_people_count > 10000 then
    raise exception 'Número de personas inválido';
  end if;
  if p_people_count < menu.min_people then
    raise exception 'Este menú es para % personas o más', menu.min_people;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'productId', p.id, 'name', p.name, 'price', p.price,
           'portions', mi.portions, 'imageUrl', p.image_url) order by p.name), '[]'::jsonb)
    into menu_lines
  from public.menu_items mi join public.products p on p.id = mi.product_id
  where mi.menu_id = menu.id;
  if jsonb_array_length(menu_lines) = 0 then raise exception 'Ese menú no tiene productos'; end if;
  return public.create_order_internal(uid, menu.id, menu.name, menu.service_type, menu_lines,
    public.menu_price_per_person(menu.id), p_people_count, p_event_date, p_delivery_time, p_address,
    p_extras, p_payment_plan, p_contact_phone, p_notes);
end $$;

-- Pedido de un menú armado por el cliente: elige los platos y las porciones por persona.
--   p_items: [{ "productId": uuid, "portions": 0.5 | 1 | 1.5 ... }]
drop function if exists public.place_custom_order(text, jsonb, int, date, text, text, jsonb, text);
create or replace function public.place_custom_order(
  p_service_type text, p_items jsonb, p_people_count int, p_event_date date, p_delivery_time text,
  p_address text, p_extras jsonb default '[]'::jsonb, p_payment_plan text default 'deposit',
  p_contact_phone text default null, p_notes text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := public.require_customer();
  lines jsonb;
  requested int;
  per_person int;
begin
  if p_service_type is null or p_service_type not in ('Breakfast', 'Lunch', 'Dinner', 'CoffeeBreak', 'Cocktail') then
    raise exception 'Tipo de servicio inválido';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Elige al menos un plato para tu menú';
  end if;
  if jsonb_array_length(p_items) > 15 then raise exception 'Tu menú puede tener hasta 15 platos'; end if;
  if p_people_count is null or p_people_count < 1 or p_people_count > 10000 then
    raise exception 'Número de personas inválido';
  end if;
  if p_people_count < public.custom_menu_min_people() then
    raise exception 'Los menús a tu medida son para % personas o más', public.custom_menu_min_people();
  end if;

  select count(distinct e ->> 'productId') into requested from jsonb_array_elements(p_items) e;
  if requested <> jsonb_array_length(p_items) then raise exception 'Hay platos repetidos en tu menú'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
    where (e ->> 'portions') is null or (e ->> 'portions')::numeric <= 0 or (e ->> 'portions')::numeric > 10
       or (e ->> 'portions')::numeric * 2 <> trunc((e ->> 'portions')::numeric * 2)
  ) then
    raise exception 'Las porciones van de ½ en ½, hasta 10 por persona';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'productId', p.id, 'name', p.name, 'price', p.price,
           'portions', (e ->> 'portions')::numeric, 'imageUrl', p.image_url) order by p.name), '[]'::jsonb),
         round(coalesce(sum(p.price * (e ->> 'portions')::numeric), 0))::int
    into lines, per_person
  from jsonb_array_elements(p_items) e
  join public.products p on p.id = (e ->> 'productId')::uuid and p.category not in ('Service', 'Tableware', 'Rental');
  if jsonb_array_length(lines) <> requested then raise exception 'Un plato de tu menú ya no está disponible'; end if;

  return public.create_order_internal(uid, null, 'Menú a tu medida', p_service_type, lines, per_person,
    p_people_count, p_event_date, p_delivery_time, p_address, p_extras, p_payment_plan, p_contact_phone, p_notes);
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
grant update (status, amount_paid, travel_minutes, pickup_status, pickup_notes, loss_charge) on public.orders to authenticated;
-- slot_bookings: sin permisos directos (solo place_menu_order / available_times).

revoke all on function public.place_menu_order(uuid, int, date, text, text, jsonb, text, text, text) from public, anon;
grant execute on function public.place_menu_order(uuid, int, date, text, text, jsonb, text, text, text) to authenticated;
revoke all on function public.place_custom_order(text, jsonb, int, date, text, text, jsonb, text, text, text) from public, anon;
grant execute on function public.place_custom_order(text, jsonb, int, date, text, text, jsonb, text, text, text) to authenticated;
revoke all on function public.create_order_internal(uuid, uuid, text, text, jsonb, int, int, date, text, text, jsonb, text, text, text)
  from public, anon, authenticated;
revoke all on function public.require_customer() from public, anon;
grant execute on function public.menu_price_per_person(uuid) to anon, authenticated;
revoke all on function public.available_times(date, int) from public, anon;
grant execute on function public.available_times(date, int) to authenticated;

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
    grant select on public.payment_settings to service_role;
  end if;
end $$;

-- =====================================================================
-- Costos del negocio: ingredientes, recetas, garzones y gastos
-- =====================================================================
-- Con esto el panel calcula la lista de compras (cuántos kilos de carne,
-- papas, aceite... para los pedidos de unas fechas) y cuánto queda realmente
-- de cada pedido después de ingredientes, garzones y gastos. Solo el admin lo ve.

-- Ingredientes con su precio de compra: por kilo, por litro o por unidad.
create table if not exists public.ingredients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  unit text not null check (unit in ('kg', 'l', 'un')),
  cost_per_unit integer not null default 0 check (cost_per_unit between 0 and 100000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists ingredients_name_key on public.ingredients (lower(trim(name)));
drop trigger if exists ingredients_touch on public.ingredients;
create trigger ingredients_touch before update on public.ingredients
  for each row execute function public.touch_updated_at();

-- Receta: cuánto lleva UNA porción del producto. En gramos si el ingrediente
-- se compra por kilo, en ml si es por litro y en unidades si es por unidad.
create table if not exists public.recipe_items (
  product_id uuid not null references public.products (id) on delete cascade,
  ingredient_id uuid not null references public.ingredients (id) on delete cascade,
  quantity numeric(10, 3) not null check (quantity > 0 and quantity <= 100000),
  primary key (product_id, ingredient_id)
);
create index if not exists recipe_items_ingredient_idx on public.recipe_items (ingredient_id);

-- Lo que el negocio le paga a cada garzón por servicio (una sola fila).
create table if not exists public.cost_settings (
  id boolean primary key default true check (id),
  waiter_cost integer not null default 0 check (waiter_cost between 0 and 10000000),
  updated_at timestamptz not null default now()
);
insert into public.cost_settings (id) values (true) on conflict do nothing;
drop trigger if exists cost_settings_touch on public.cost_settings;
create trigger cost_settings_touch before update on public.cost_settings
  for each row execute function public.touch_updated_at();

-- Otros gastos (gas, transporte, arriendo, envases...) que se restan del periodo.
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  spent_on date not null,
  description text not null check (length(trim(description)) between 1 and 120),
  amount integer not null check (amount between 1 and 1000000000),
  created_at timestamptz not null default now()
);
create index if not exists expenses_spent_on_idx on public.expenses (spent_on);

alter table public.ingredients enable row level security;
alter table public.recipe_items enable row level security;
alter table public.cost_settings enable row level security;
alter table public.expenses enable row level security;
revoke all on public.ingredients, public.recipe_items, public.cost_settings, public.expenses from anon, authenticated;
grant select, insert, update, delete on public.ingredients, public.recipe_items, public.expenses to authenticated;
grant select on public.cost_settings to authenticated;
grant update (waiter_cost) on public.cost_settings to authenticated;

drop policy if exists "admin gestiona ingredientes" on public.ingredients;
create policy "admin gestiona ingredientes" on public.ingredients for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin gestiona recetas" on public.recipe_items;
create policy "admin gestiona recetas" on public.recipe_items for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin ve costos" on public.cost_settings;
create policy "admin ve costos" on public.cost_settings for select to authenticated using (public.is_admin());
drop policy if exists "admin edita costos" on public.cost_settings;
create policy "admin edita costos" on public.cost_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin gestiona gastos" on public.expenses;
create policy "admin gestiona gastos" on public.expenses for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Reemplaza la receta de un producto de una vez (todo o nada).
--   p_items: [{ "ingredientId": uuid, "quantity": 150 }]
create or replace function public.save_recipe(p_product_id uuid, p_items jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Solo el administrador edita recetas' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_items, '[]'::jsonb)) > 40 then
    raise exception 'Receta inválida (máximo 40 ingredientes)' using errcode = '22023';
  end if;
  if not exists (select 1 from public.products where id = p_product_id) then
    raise exception 'Producto no encontrado' using errcode = 'P0002';
  end if;
  delete from public.recipe_items where product_id = p_product_id;
  insert into public.recipe_items (product_id, ingredient_id, quantity)
  select p_product_id, (e ->> 'ingredientId')::uuid, sum((e ->> 'quantity')::numeric)
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e
  group by (e ->> 'ingredientId')::uuid;
end $$;
revoke all on function public.save_recipe(uuid, jsonb) from public, anon;
grant execute on function public.save_recipe(uuid, jsonb) to authenticated;

-- =====================================================================
-- Operación del servicio: ajustes, capacidad por día y personal
-- =====================================================================
-- Minutos que el equipo llega antes para montar, y máximo de personas que la
-- cocina atiende en un día (0 = sin límite).
alter table public.cost_settings add column if not exists setup_minutes integer not null default 30;
alter table public.cost_settings add column if not exists max_people_per_day integer not null default 0;
do $$ begin
  alter table public.cost_settings add constraint cost_settings_setup_minutes_check check (setup_minutes between 0 and 600);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.cost_settings add constraint cost_settings_max_people_check check (max_people_per_day between 0 and 100000);
exception when duplicate_object then null; end $$;
-- Máximo de personas por horario de entrega (0 = sin límite).
alter table public.cost_settings add column if not exists max_people_per_slot integer not null default 0;
do $$ begin
  alter table public.cost_settings add constraint cost_settings_max_people_slot_check check (max_people_per_slot between 0 and 100000);
exception when duplicate_object then null; end $$;
grant update (waiter_cost, setup_minutes, max_people_per_day, max_people_per_slot) on public.cost_settings to authenticated;

-- Personas que el día p_date todavía se pueden atender (null = sin límite).
create or replace function public.day_people_left(p_date date)
returns int language sql stable security definer set search_path = public as $$
  select case when s.max_people_per_day = 0 then null
              else greatest(s.max_people_per_day - coalesce((
                select sum(o.people_count) from public.orders o
                where o.event_date = p_date and o.status <> 'Cancelled'), 0), 0)::int end
  from public.cost_settings s where s.id;
$$;
revoke all on function public.day_people_left(date) from public, anon, authenticated;

-- Personas que todavía caben en un horario de p_date (null = sin límite).
create or replace function public.slot_people_left(p_date date, p_slot text)
returns int language sql stable security definer set search_path = public as $$
  select case when s.max_people_per_slot = 0 then null
              else greatest(s.max_people_per_slot - coalesce((
                select sum(o.people_count) from public.orders o
                where o.event_date = p_date and o.delivery_time = p_slot and o.status <> 'Cancelled'), 0), 0)::int end
  from public.cost_settings s where s.id;
$$;
revoke all on function public.slot_people_left(date, text) from public, anon, authenticated;

-- =====================================================================
-- Cancelar un pedido libera su horario y devuelve el stock de sus extras
-- =====================================================================
-- Garzones, vajilla y montaje no usan stock, así que no se devuelven. Un pedido
-- cancelado no se reabre: su horario ya pudo tomarlo otro cliente.
-- Cancelación: cuándo, quién (cliente o negocio) y cuánto se devuelve de lo
-- pagado según la política (el admin lo puede ajustar). refunded_at = el admin ya
-- hizo la devolución. Lo pagado menos lo devuelto es lo que se queda el negocio.
alter table public.orders add column if not exists cancelled_at timestamptz;
alter table public.orders add column if not exists cancelled_by text;
alter table public.orders add column if not exists refund_amount integer not null default 0;
alter table public.orders add column if not exists refunded_at timestamptz;
do $$ begin
  alter table public.orders add constraint orders_cancelled_by_check check (cancelled_by in ('customer', 'business'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.orders add constraint orders_refund_amount_check check (refund_amount between 0 and amount_paid);
exception when duplicate_object then null; end $$;
grant update (cancelled_by, refund_amount, refunded_at) on public.orders to authenticated;

create or replace function public.orders_release_on_cancel()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  extra record;
begin
  if new.status is not distinct from old.status then return new; end if;
  if old.status = 'Cancelled' then
    raise exception 'Un pedido cancelado no se puede reabrir: el cliente debe hacer uno nuevo';
  end if;
  if new.status <> 'Cancelled' then return new; end if;
  new.cancelled_at := now();

  update public.slot_bookings set count = greatest(count - 1, 0)
  where event_date = old.event_date and delivery_time = old.delivery_time;

  for extra in
    select p.id, sum((e ->> 'quantity')::int) as quantity
    from jsonb_array_elements(coalesce(old.extras, '[]'::jsonb)) e
    join public.products p on p.id = (e ->> 'productId')::uuid
    where coalesce(e ->> 'category', p.category) not in ('Service', 'Tableware', 'Rental')
    group by p.id
    order by p.id
  loop
    update public.products set stock = stock + extra.quantity where id = extra.id;
  end loop;
  return new;
end $$;
revoke all on function public.orders_release_on_cancel() from public, anon, authenticated;
drop trigger if exists orders_cancel on public.orders;
create trigger orders_cancel before update of status on public.orders
  for each row execute function public.orders_release_on_cancel();

-- Corrige los cupos de pedidos cancelados antes de este cambio: cada horario
-- cuenta solo sus pedidos no cancelados.
update public.slot_bookings s set count = coalesce((
  select count(*) from public.orders o
  where o.event_date = s.event_date and o.delivery_time = s.delivery_time and o.status <> 'Cancelled'), 0)
where s.count is distinct from coalesce((
  select count(*) from public.orders o
  where o.event_date = s.event_date and o.delivery_time = s.delivery_time and o.status <> 'Cancelled'), 0);

-- Equipo del negocio y quién va a cada servicio. Solo el admin lo ve.
create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  phone text not null default '' check (length(phone) <= 30),
  role text not null default 'waiter' check (role in ('waiter', 'driver', 'kitchen', 'setup', 'other')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.order_staff (
  order_id uuid not null references public.orders (id) on delete cascade,
  staff_id uuid not null references public.staff (id) on delete cascade,
  primary key (order_id, staff_id)
);
create index if not exists order_staff_staff_idx on public.order_staff (staff_id);

alter table public.staff enable row level security;
alter table public.order_staff enable row level security;
revoke all on public.staff, public.order_staff from anon, authenticated;
grant select, insert, update, delete on public.staff to authenticated;
grant select on public.order_staff to authenticated;
drop policy if exists "admin gestiona personal" on public.staff;
create policy "admin gestiona personal" on public.staff for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin ve asignaciones" on public.order_staff;
create policy "admin ve asignaciones" on public.order_staff for select to authenticated using (public.is_admin());

-- Reemplaza el equipo de un servicio de una vez (todo o nada).
create or replace function public.set_order_staff(p_order_id uuid, p_staff_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Solo el administrador asigna personal' using errcode = '42501';
  end if;
  if not exists (select 1 from public.orders where id = p_order_id) then
    raise exception 'Pedido no encontrado' using errcode = 'P0002';
  end if;
  if coalesce(array_length(p_staff_ids, 1), 0) > 50 then
    raise exception 'Máximo 50 personas por servicio' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(coalesce(p_staff_ids, '{}')) x where not exists (select 1 from public.staff s where s.id = x)) then
    raise exception 'Esa persona ya no está en tu equipo' using errcode = 'P0002';
  end if;
  delete from public.order_staff where order_id = p_order_id;
  insert into public.order_staff (order_id, staff_id)
  select distinct p_order_id, x from unnest(coalesce(p_staff_ids, '{}')) x;
end $$;
revoke all on function public.set_order_staff(uuid, uuid[]) from public, anon;
grant execute on function public.set_order_staff(uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Política de cancelación (Panel → Pagos). Cancelando con cancel_full_days o
-- más días de anticipación se devuelve todo lo pagado; desde cancel_partial_days,
-- cancel_partial_percent %; con menos, nada. La ve cualquiera (antes de pedir).
-- ---------------------------------------------------------------------------
alter table public.payment_settings add column if not exists cancel_full_days integer not null default 7;
alter table public.payment_settings add column if not exists cancel_partial_days integer not null default 3;
alter table public.payment_settings add column if not exists cancel_partial_percent integer not null default 50;
do $$ begin
  alter table public.payment_settings add constraint payment_settings_cancel_check check (
    cancel_full_days between 0 and 60
    and cancel_partial_days between 0 and cancel_full_days
    and cancel_partial_percent between 0 and 100);
exception when duplicate_object then null; end $$;
grant update (cancel_full_days, cancel_partial_days, cancel_partial_percent) on public.payment_settings to authenticated;

create or replace function public.get_cancellation_policy()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object('fullDays', cancel_full_days, 'partialDays', cancel_partial_days,
                           'partialPercent', cancel_partial_percent)
  from public.payment_settings;
$$;
revoke all on function public.get_cancellation_policy() from public;
grant execute on function public.get_cancellation_policy() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Endurecimiento (avisos del linter de Supabase)
-- Las funciones de trigger no se llaman por la API: se quita EXECUTE a los roles
-- de la API (el trigger sigue funcionando). Las funciones auxiliares quedan con
-- search_path fijo.
-- ---------------------------------------------------------------------------
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
alter function public.custom_menu_min_people() set search_path = public;
alter function public.delivery_slots() set search_path = public;
alter function public.order_amount_due(int, int, text, text) set search_path = public;
alter function public.touch_updated_at() set search_path = public;
alter function public.orders_payment_touch() set search_path = public;
