-- Mensaje fijo que el agente envía cuando la solicitud queda con la coordinadora.
-- El texto de Animalgrace (ambas sucursales) se cargó directo en producción.
ALTER TABLE public.clinic_settings ADD COLUMN IF NOT EXISTS coordination_ack_message TEXT;
COMMENT ON COLUMN public.clinic_settings.coordination_ack_message IS 'Mensaje fijo que envía el agente al tutor cuando su solicitud queda en manos de la coordinadora (request_scheduling_coordination). NULL = respuesta libre de la IA.';
