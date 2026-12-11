alter table public.channel_connections enable row level security;
alter table public.channel_connections force row level security;
alter table public.conversations enable row level security;
alter table public.conversations force row level security;
alter table public.messages enable row level security;
alter table public.messages force row level security;

drop policy if exists "channel_connections: workspace members can read" on public.channel_connections;
drop policy if exists "channel_connections: workspace members can insert" on public.channel_connections;
drop policy if exists "channel_connections: workspace members can update" on public.channel_connections;
drop policy if exists "channel_connections: workspace members can delete" on public.channel_connections;

create policy "channel_connections: workspace admins can read"
  on public.channel_connections for select
  using (
    exists (
      select 1
      from public.workspace_members wm
      where wm.workspace_id = channel_connections.workspace_id
        and wm.user_id = auth.uid()
        and wm.role = 'admin'
    )
  );

create policy "channel_connections: workspace admins can insert"
  on public.channel_connections for insert
  with check (
    exists (
      select 1
      from public.workspace_members wm
      where wm.workspace_id = channel_connections.workspace_id
        and wm.user_id = auth.uid()
        and wm.role = 'admin'
    )
  );

create policy "channel_connections: workspace admins can update"
  on public.channel_connections for update
  using (
    exists (
      select 1
      from public.workspace_members wm
      where wm.workspace_id = channel_connections.workspace_id
        and wm.user_id = auth.uid()
        and wm.role = 'admin'
    )
  )
  with check (
    exists (
      select 1
      from public.workspace_members wm
      where wm.workspace_id = channel_connections.workspace_id
        and wm.user_id = auth.uid()
        and wm.role = 'admin'
    )
  );

create policy "channel_connections: workspace admins can delete"
  on public.channel_connections for delete
  using (
    exists (
      select 1
      from public.workspace_members wm
      where wm.workspace_id = channel_connections.workspace_id
        and wm.user_id = auth.uid()
        and wm.role = 'admin'
    )
  );
