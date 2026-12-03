-- ============================================================
-- 保证每个 task 只有一条纪要，避免并发 summarize 产生重复行。
-- 先清理历史重复数据（保留 created_at 最新的一条，时间相同则保留 id 较大者），
-- 再建立唯一索引供 Edge Function 的 upsert(onConflict: 'task_id') 使用。
-- ============================================================

with ranked as (
  select
    id,
    row_number() over (
      partition by task_id
      order by created_at desc, id desc
    ) as rn
  from public.minutes
)
delete from public.minutes m
using ranked r
where m.id = r.id
  and r.rn > 1;

create unique index if not exists minutes_task_id_key
  on public.minutes (task_id);
