-- Registro de citas eliminadas + contador mensual de citas para el panel HQ.
-- Antes de esto, un DELETE en appointments no dejaba ningún rastro: solo se
-- notaba porque el total bajaba.

CREATE TABLE IF NOT EXISTS public.appointment_deletions (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    appointment_id   UUID NOT NULL,
    clinic_id        UUID NOT NULL,
    appointment_date TIMESTAMPTZ,
    status           TEXT,
    service          TEXT,
    patient_name     TEXT,
    created_at       TIMESTAMPTZ,          -- cuándo se había creado la cita
    deleted_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_by       UUID                  -- auth.uid() de quien borró (NULL = sistema)
);

CREATE INDEX IF NOT EXISTS idx_appointment_deletions_clinic_deleted
    ON public.appointment_deletions (clinic_id, deleted_at DESC);

ALTER TABLE public.appointment_deletions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS appointment_deletions_service_role ON public.appointment_deletions;
CREATE POLICY appointment_deletions_service_role ON public.appointment_deletions
    FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.log_appointment_deletion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.appointment_deletions
        (appointment_id, clinic_id, appointment_date, status, service, patient_name, created_at, deleted_by)
    VALUES
        (OLD.id, OLD.clinic_id, OLD.appointment_date, OLD.status, OLD.service, OLD.patient_name, OLD.created_at, auth.uid());
    RETURN OLD;
EXCEPTION WHEN OTHERS THEN
    -- Registrar nunca debe impedir el borrado.
    RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.log_appointment_deletion() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS tr_log_appointment_deletion ON public.appointments;
CREATE TRIGGER tr_log_appointment_deletion
    BEFORE DELETE ON public.appointments
    FOR EACH ROW EXECUTE FUNCTION public.log_appointment_deletion();

-- Contador mensual por clínica (zona horaria de cada clínica):
--   agregadas   → citas creadas ese mes (created_at), incluidas las que luego se borraron
--   eliminadas  → citas borradas ese mes (deleted_at)
--   canceladas / completadas → citas con FECHA de cita en ese mes y ese estado
CREATE OR REPLACE FUNCTION public.get_hq_appointment_monthly(p_months INT DEFAULT 6)
RETURNS TABLE (clinic_id UUID, month TEXT, added BIGINT, deleted BIGINT, cancelled BIGINT, completed BIGINT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'Acceso denegado';
    END IF;

    RETURN QUERY
    WITH tz AS (
        SELECT cs.id, public.safe_timezone(cs.timezone) AS tz FROM public.clinic_settings cs
    ),
    since AS (
        SELECT date_trunc('month', now()) - make_interval(months => GREATEST(p_months, 1) - 1) AS d
    ),
    ev AS (
        SELECT a.clinic_id AS cid, to_char(a.created_at AT TIME ZONE tz.tz, 'YYYY-MM') AS m, 'added'::text AS k
        FROM public.appointments a JOIN tz ON tz.id = a.clinic_id
        WHERE a.created_at >= (SELECT s.d FROM since s) - interval '1 day'
        UNION ALL
        SELECT ad.clinic_id, to_char(ad.created_at AT TIME ZONE tz.tz, 'YYYY-MM'), 'added'
        FROM public.appointment_deletions ad JOIN tz ON tz.id = ad.clinic_id
        WHERE ad.created_at >= (SELECT s.d FROM since s) - interval '1 day'
        UNION ALL
        SELECT ad.clinic_id, to_char(ad.deleted_at AT TIME ZONE tz.tz, 'YYYY-MM'), 'deleted'
        FROM public.appointment_deletions ad JOIN tz ON tz.id = ad.clinic_id
        WHERE ad.deleted_at >= (SELECT s.d FROM since s) - interval '1 day'
        UNION ALL
        SELECT a.clinic_id, to_char(a.appointment_date AT TIME ZONE tz.tz, 'YYYY-MM'),
               CASE a.status WHEN 'cancelled' THEN 'cancelled' ELSE 'completed' END
        FROM public.appointments a JOIN tz ON tz.id = a.clinic_id
        WHERE a.status IN ('cancelled', 'completed')
          AND a.appointment_date >= (SELECT s.d FROM since s) - interval '1 day'
    )
    SELECT ev.cid, ev.m,
           count(*) FILTER (WHERE ev.k = 'added'),
           count(*) FILTER (WHERE ev.k = 'deleted'),
           count(*) FILTER (WHERE ev.k = 'cancelled'),
           count(*) FILTER (WHERE ev.k = 'completed')
    FROM ev
    WHERE ev.m >= to_char((SELECT s.d FROM since s), 'YYYY-MM')
    GROUP BY ev.cid, ev.m;
END;
$$;

REVOKE ALL ON FUNCTION public.get_hq_appointment_monthly(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_hq_appointment_monthly(INT) TO authenticated, service_role;
