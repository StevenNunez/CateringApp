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

-- ---------- carrito ----------
create table if not exists public.cart_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  quantity integer not null check (quantity between 1 and 500),
  created_at timestamptz not null default now(),
  unique (user_id, product_id)
);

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
drop trigger if exists orders_touch on public.orders;
create trigger orders_touch before update on public.orders for each row execute function public.touch_updated_at();

-- =====================================================================
-- Reglas de negocio (iguales a src/shared/rules.js del frontend)
-- =====================================================================
create or replace function public.delivery_slots()
returns text[] language sql immutable as $$
  select array['10:00', '12:00', '14:00', '16:00', '18:00', '20:00'];
$$;

-- Horarios con cupo para una fecha (máx. 2 pedidos por horario; hoy, con 2 h de anticipación).
create or replace function public.available_times(p_date date)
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
  foreach slot in array public.delivery_slots() loop
    select count into taken from public.slot_bookings where event_date = p_date and delivery_time = slot;
    if coalesce(taken, 0) >= 2 then continue; end if;
    if p_date = today and split_part(slot, ':', 1)::int * 60 + split_part(slot, ':', 2)::int < now_minutes + 120 then
      continue;
    end if;
    result := result || slot;
  end loop;
  return result;
end $$;

-- Crea el pedido desde el carrito del usuario, en UNA transacción:
-- precios y total desde la base, descuenta stock, ocupa el cupo y vacía el carrito.
create or replace function public.place_order(
  p_event_date date, p_delivery_time text, p_address text, p_people_count int
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  profile public.profiles%rowtype;
  line record;
  order_items jsonb := '[]'::jsonb;
  order_total int := 0;
  new_order public.orders%rowtype;
  addr text := trim(coalesce(p_address, ''));
  lines_count int;
begin
  if uid is null then
    raise exception 'Inicia sesión para hacer un pedido' using errcode = '28000';
  end if;
  if p_event_date is null then raise exception 'Fecha inválida'; end if;
  if not (p_delivery_time = any (public.delivery_slots())) then raise exception 'Horario inválido'; end if;
  if length(addr) < 5 or length(addr) > 300 then raise exception 'Dirección inválida'; end if;
  if p_people_count is null or p_people_count < 1 or p_people_count > 10000 then
    raise exception 'Número de personas inválido';
  end if;
  if not (p_delivery_time = any (public.available_times(p_event_date))) then
    raise exception 'Ese horario ya no está disponible, elige otro';
  end if;

  select count(*) into lines_count from public.cart_items where user_id = uid;
  if lines_count = 0 then raise exception 'Tu carrito está vacío'; end if;
  if lines_count > 50 then raise exception 'Demasiados productos distintos en el pedido'; end if;

  -- Cupo del horario (el bloqueo de la fila evita que dos pedidos tomen el último cupo).
  insert into public.slot_bookings as s (event_date, delivery_time, count)
  values (p_event_date, p_delivery_time, 1)
  on conflict (event_date, delivery_time) do update set count = s.count + 1
  where s.count < 2;
  if not found then raise exception 'Ese horario se acaba de llenar, elige otro'; end if;

  -- Productos: se bloquean en orden de id para evitar bloqueos cruzados.
  for line in
    select c.quantity, p.id, p.name, p.price, p.stock, p.image_url
    from public.cart_items c
    join public.products p on p.id = c.product_id
    where c.user_id = uid
    order by p.id
    for update of p
  loop
    if line.stock < line.quantity then
      raise exception 'No hay stock suficiente de "%"', line.name;
    end if;
    update public.products set stock = stock - line.quantity where id = line.id;
    order_items := order_items || jsonb_build_object(
      'productId', line.id, 'name', line.name, 'price', line.price,
      'quantity', line.quantity, 'imageUrl', line.image_url);
    order_total := order_total + line.price * line.quantity;
  end loop;

  select * into profile from public.profiles where id = uid;
  insert into public.orders (user_id, user_email, user_name, event_date, delivery_time, address, people_count, items, total)
  values (uid, profile.email, profile.name, p_event_date, p_delivery_time, addr, p_people_count, order_items, order_total)
  returning * into new_order;

  delete from public.cart_items where user_id = uid;

  return jsonb_build_object('id', new_order.id, 'total', new_order.total, 'status', new_order.status,
    'eventDate', new_order.event_date, 'deliveryTime', new_order.delivery_time);
end $$;

-- =====================================================================
-- Seguridad (Row Level Security)
-- =====================================================================
alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.cart_items enable row level security;
alter table public.orders enable row level security;
alter table public.slot_bookings enable row level security;

-- Permisos de tabla: lo mínimo; las políticas filtran por fila.
revoke all on public.profiles, public.products, public.cart_items, public.orders, public.slot_bookings from anon, authenticated;
grant select on public.products to anon, authenticated;
grant insert, update, delete on public.products to authenticated;
grant select on public.profiles to authenticated;
grant update (name) on public.profiles to authenticated;
grant select, insert, delete on public.cart_items to authenticated;
grant update (quantity) on public.cart_items to authenticated;
grant select on public.orders to authenticated;
grant update (status) on public.orders to authenticated;
-- slot_bookings: sin permisos directos (solo place_order / available_times).

revoke all on function public.place_order(date, text, text, int) from public, anon;
grant execute on function public.place_order(date, text, text, int) to authenticated;
revoke all on function public.available_times(date) from public, anon;
grant execute on function public.available_times(date) to authenticated;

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

drop policy if exists "mi carrito" on public.cart_items;
create policy "mi carrito" on public.cart_items for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "mis pedidos o admin" on public.orders;
create policy "mis pedidos o admin" on public.orders for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists "admin cambia estado" on public.orders;
create policy "admin cambia estado" on public.orders for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
