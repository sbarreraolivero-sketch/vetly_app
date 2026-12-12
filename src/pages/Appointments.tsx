import React, { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createPortal } from 'react-dom'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import {
    Calendar,
    Clock,
    User,
    Phone,
    Search,
    Plus,
    MoreVertical,
    CheckCircle2,
    XCircle,
    AlertCircle,
    Loader2,
    X,
    LayoutList,
    Calendar as CalendarIcon,
    RefreshCw,
    Settings,
    ChevronRight,
    Trash2,
    MessageCircle,
    MapPin,
    ExternalLink,
    Mail,
} from 'lucide-react'
import { cn, formatPhoneNumber, getStatusColor, getStatusLabel } from '@/lib/utils'
import { supabase, fetchAllRows } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { CalendarView, CalendarEvent } from '@/components/calendar/CalendarView'
import { MobileCalendarView } from '@/components/calendar/MobileCalendarView'
import { GuideBox } from '@/components/ui/GuideBox'
import { RoutePlanPanel } from '@/components/appointments/RoutePlanPanel'
import { SchedulingRequestsPanel } from '@/components/appointments/SchedulingRequestsPanel'
import { useClinicTimezone } from '@/hooks/useClinicTimezone'

interface Appointment {
    id: string
    patient_name: string
    tutor_name?: string | null
    phone_number: string
    email?: string | null
    service: string
    appointment_date: string
    appointment_time: string
    status: 'pending' | 'confirmed' | 'cancelled' | 'completed'
    notes: string | null
    google_event_id?: string | null
    professional_id?: string | null
    address?: string | null
    address_references?: string | null
    duration_minutes?: number
    tutor_id?: string | null
    pet_id?: string | null
}

interface ClinicProfessional {
    member_id: string
    first_name: string | null
    last_name: string | null
    email: string
    role: string
    job_title: string | null
    specialty: string | null
    color: string | null
    working_hours: Record<string, { enabled: boolean; start: string; end: string }> | null
}

const tabs = [
    { id: 'all', label: 'Todas' },
    { id: 'pending', label: 'Pendientes' },
    { id: 'confirmed', label: 'Confirmadas' },
    { id: 'completed', label: 'Completadas' },
]

const INITIAL_FORM_STATE = {
    patient_name: '',
    tutor_name: '',
    phone_number: '',
    email: '',
    service: '',
    appointment_date: '',
    appointment_time: '',
    notes: '',
    professional_id: '',
    address: '',
    address_references: '',
    tutor_id: null as string | null,
    pet_id: null as string | null
}

export default function Appointments() {
    const { user, profile, session, member, loading: authLoading } = useAuth()
    const isProfessional = member?.role === 'professional'
    const queryClient = useQueryClient()
    const [initializing, setInitializing] = useState(true)
    const [activeTab, setActiveTab] = useState('all')
    const [searchQuery, setSearchQuery] = useState('')

    // Modal state
    const [showModal, setShowModal] = useState(false)
    const [saving, setSaving] = useState(false)
    const [editingId, setEditingId] = useState<string | null>(null)
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const [googleEvents] = useState<CalendarEvent[]>([])
    const [newAppointment, setNewAppointment] = useState(INITIAL_FORM_STATE)
    const [selectedServices, setSelectedServices] = useState<string[]>([])
    const [serviceDropdownVal, setServiceDropdownVal] = useState('')
    const [filteredTutors, setFilteredTutors] = useState<any[]>([])
    const [showTutorAutocomplete, setShowTutorAutocomplete] = useState(false)
    const [filteredPatients, setFilteredPatients] = useState<any[]>([])
    const [showPatientAutocomplete, setShowPatientAutocomplete] = useState(false)
    const [professionalFilter, setProfessionalFilter] = useState<string>('all')

    // Menú de acciones (Editar/Eliminar) por fila — antes era un dropdown que se
    // abría solo con el mouse encima (CSS group-hover), sin ningún control por
    // clic. Reemplazado por uno controlado por estado + clic-afuera-para-cerrar.
    const [openMenuId, setOpenMenuId] = useState<string | null>(null)
    useEffect(() => {
        if (!openMenuId) return
        const handleClickOutside = (e: MouseEvent) => {
            const target = e.target as HTMLElement
            if (!target.closest('[data-appointment-menu]')) setOpenMenuId(null)
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [openMenuId])

    // Barra de scroll horizontal "espejo" arriba de la tabla — la tabla es angosta
    // en pantallas chicas pero muy alta (muchas filas), así que el scrollbar nativo
    // del contenedor overflow-x-auto queda al fondo, invisible sin bajar mucho.
    const tableScrollRef = useRef<HTMLDivElement>(null)
    const topScrollRef = useRef<HTMLDivElement>(null)
    const topScrollSpacerRef = useRef<HTMLDivElement>(null)
    const isSyncingScrollRef = useRef(false)

    const handleTopScroll = () => {
        if (isSyncingScrollRef.current) { isSyncingScrollRef.current = false; return }
        if (!topScrollRef.current || !tableScrollRef.current) return
        isSyncingScrollRef.current = true
        tableScrollRef.current.scrollLeft = topScrollRef.current.scrollLeft
    }
    const handleTableScroll = () => {
        if (isSyncingScrollRef.current) { isSyncingScrollRef.current = false; return }
        if (!topScrollRef.current || !tableScrollRef.current) return
        isSyncingScrollRef.current = true
        topScrollRef.current.scrollLeft = tableScrollRef.current.scrollLeft
    }

    // Datos de la página vía React Query — cacheados entre navegaciones (5 min de
    // staleTime global, definido en main.tsx). Volver a esta página ya no repite
    // las 5 consultas desde cero: solo refetchea si el caché venció.
    const clinicIdForQueries = profile?.clinic_id

    const { data: appointments = [], isLoading: apptsLoading } = useQuery<Appointment[]>({
        queryKey: ['appointments', clinicIdForQueries],
        queryFn: async () => {
            const threeMonthsAgo = new Date()
            threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3)
            const { data, error } = await supabase
                .from('appointments')
                .select('*')
                .eq('clinic_id', clinicIdForQueries as string)
                // Las citas de estética viven en /app/grooming — fuera de la agenda médica.
                .or('appointment_type.is.null,appointment_type.eq.medical')
                .gte('appointment_date', threeMonthsAgo.toISOString())
                .order('appointment_date', { ascending: false })
            if (error) throw error
            return (data || []) as Appointment[]
        },
        enabled: !!clinicIdForQueries,
        staleTime: 1000 * 60 * 2,
    })

    const { data: services = [], isLoading: servicesLoading } = useQuery<any[]>({
        queryKey: ['clinic-services', clinicIdForQueries],
        queryFn: async () => {
            const { data, error } = await (supabase as any)
                .from('clinic_services')
                .select('*')
                .eq('clinic_id', clinicIdForQueries as string)
                .order('name')
            if (error) throw error
            return data || []
        },
        enabled: !!clinicIdForQueries,
    })

    const { data: professionals = [], isLoading: professionalsLoading } = useQuery<ClinicProfessional[]>({
        queryKey: ['clinic-professionals', clinicIdForQueries],
        queryFn: async () => {
            const { data, error } = await (supabase as any).rpc('get_clinic_professionals', {
                p_clinic_id: clinicIdForQueries,
            })
            if (error) throw error
            return data || []
        },
        enabled: !!clinicIdForQueries,
    })

    const { data: tutors = [], isLoading: tutorsLoading } = useQuery<any[]>({
        queryKey: ['appointments-tutors', clinicIdForQueries],
        queryFn: async () => {
            const [contactsRes, histRes] = await Promise.all([
                fetchAllRows<any>(() => (supabase as any).rpc('get_unified_contacts', { p_clinic_id: clinicIdForQueries }))
                    .then(data => ({ data }), () => ({ data: null })),
                supabase.from('appointments').select('tutor_name, phone_number, address, tutor_id').eq('clinic_id', clinicIdForQueries as string)
            ])

            const tutorMap = new Map()

            // 1. Add official contacts
            if (contactsRes.data) {
                contactsRes.data.filter((c: any) => c.type === 'tutor').forEach((t: any) => {
                    if (t.name) tutorMap.set(t.name.toLowerCase().trim(), t)
                })
            }

            // 2. Enrich with historical data from appointments (in case they are not in tutors table)
            if (histRes.data) {
                histRes.data.forEach((app: any) => {
                    const nameLower = app.tutor_name?.toLowerCase().trim()
                    if (nameLower && !tutorMap.has(nameLower)) {
                        tutorMap.set(nameLower, {
                            id: app.tutor_id || null,
                            name: app.tutor_name,
                            phone_number: app.phone_number,
                            address: app.address,
                            is_historical: true
                        })
                    }
                })
            }

            return Array.from(tutorMap.values())
        },
        enabled: !!clinicIdForQueries,
    })

    const { data: patients = [], isLoading: patientsLoading } = useQuery<any[]>({
        queryKey: ['patients', clinicIdForQueries],
        queryFn: async () => {
            return await fetchAllRows<any>(() => supabase
                .from('patients')
                .select('*')
                .eq('clinic_id', clinicIdForQueries as string)
                .order('name')
                .order('id'))
        },
        enabled: !!clinicIdForQueries,
    })

    // Misma consulta (y caché) que la página Tutores: trae id + teléfono de cada tutor
    // registrado, para reconocer en la agenda a un cliente antiguo por su teléfono
    // aunque la cita (p. ej. creada por la IA) no venga enlazada con tutor_id.
    const { data: tutorContacts = [] } = useQuery<any[]>({
        queryKey: ['unified-contacts', clinicIdForQueries],
        queryFn: async () => {
            const data = await fetchAllRows<any>(() => (supabase as any).rpc('get_unified_contacts', { p_clinic_id: clinicIdForQueries }))
            return (data || []).filter((c: any) => c.type === 'tutor')
        },
        enabled: !!clinicIdForQueries,
    })

    const navigate = useNavigate()
    const digitsOf = (p?: string | null) => (p || '').replace(/\D/g, '')
    const normName = (n?: string | null) => (n || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim()

    const tutorLinkIndex = React.useMemo(() => {
        const byId = new Map<string, any>()
        const byDigits = new Map<string, any>()
        for (const t of tutorContacts) {
            byId.set(t.id, t)
            const d = digitsOf(t.phone_number)
            if (d.length < 8) continue
            const prev = byDigits.get(d)
            const isReal = (x: any) => !!x?.name && x.name.trim() !== '' && x.name.trim() !== 'Sin nombre'
            if (!prev || (!isReal(prev) && isReal(t))) byDigits.set(d, t)
        }
        const petsByTutor = new Map<string, any[]>()
        for (const p of patients) {
            if (!p.tutor_id || p.death_date) continue
            const arr = petsByTutor.get(p.tutor_id) || []
            arr.push(p)
            petsByTutor.set(p.tutor_id, arr)
        }
        return { byId, byDigits, petsByTutor }
    }, [tutorContacts, patients])

    /** Tutor y mascota registrados de una cita: por tutor_id/pet_id si vienen,
     *  si no por teléfono (tutor) y por nombre dentro de sus mascotas (paciente). */
    const resolveApptLinks = (a: any): { tutorId: string | null; petId: string | null } => {
        let tutorId: string | null = a.tutor_id && tutorLinkIndex.byId.has(a.tutor_id) ? a.tutor_id : null
        if (!tutorId) {
            const d = digitsOf(a.phone_number)
            if (d.length >= 8) tutorId = tutorLinkIndex.byDigits.get(d)?.id || null
        }
        let petId: string | null = a.pet_id || a.patient_id || null
        if (!petId && tutorId) {
            const pets = tutorLinkIndex.petsByTutor.get(tutorId) || []
            const n = normName(a.patient_name)
            petId = pets.find(p => normName(p.name) === n)?.id || null
            if (!petId && (n === '' || n === 'sin nombre') && pets.length === 1) petId = pets[0].id
        }
        return { tutorId, petId }
    }

    const dataLoading = apptsLoading || servicesLoading || professionalsLoading || tutorsLoading || patientsLoading

    // Date filter state
    const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'tomorrow' | 'week' | 'month'>('all')
    const [showDatePicker, setShowDatePicker] = useState(false)
    const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list')

    // La tabla (y por lo tanto tableScrollRef/topScrollSpacerRef) solo existe en el
    // DOM una vez que dataLoading pasa a false y viewMode es 'list' — mientras carga,
    // la página muestra un spinner y los refs son null. Este efecto debe re-ejecutarse
    // en ese momento, no solo al montar, o el ancho de la barra espejo queda en 0.
    useEffect(() => {
        const tableEl = tableScrollRef.current
        const spacerEl = topScrollSpacerRef.current
        if (!tableEl || !spacerEl) return
        const innerTable = tableEl.querySelector('table')
        if (!innerTable) return

        const syncWidth = () => { spacerEl.style.width = `${innerTable.scrollWidth}px` }
        syncWidth()

        const resizeObserver = new ResizeObserver(syncWidth)
        resizeObserver.observe(innerTable)
        return () => resizeObserver.disconnect()
        // Causa raíz real del bug encontrado en verificación: cuando dataLoading pasa
        // a false, hay un render intermedio donde `initializing` todavía es true (se
        // apaga en un efecto aparte, un ciclo después) — ese render sigue mostrando el
        // splash, sin la tabla montada. Sin `initializing` en las deps, este efecto se
        // disparaba con tableEl/spacerEl aún null y nunca se re-ejecutaba después.
    }, [dataLoading, viewMode, initializing])

    // Plan de ruta (solo clínicas móviles con sectorización configurada)
    const { timezone } = useClinicTimezone()
    const clinicId = member?.clinic_id || profile?.clinic_id
    const [routeSectors, setRouteSectors] = useState<string[] | null>(null)
    const [coordinatorApproval, setCoordinatorApproval] = useState(false)
    const [section, setSection] = useState<'appointments' | 'requests'>(() => {
        try { return sessionStorage.getItem('appointments_section') === 'requests' ? 'requests' : 'appointments' } catch { return 'appointments' }
    })
    const changeSection = (s: 'appointments' | 'requests') => {
        setSection(s)
        try { sessionStorage.setItem('appointments_section', s) } catch { /* sin storage */ }
    }
    const showSectionTabs = !isProfessional && coordinatorApproval && !!clinicId
    const showAgenda = !showSectionTabs || section === 'appointments'
    const { data: pendingRequestsCount = 0 } = useQuery<number>({
        queryKey: ['scheduling-requests-count', clinicId],
        enabled: showSectionTabs,
        refetchInterval: 60_000,
        refetchOnWindowFocus: true,
        queryFn: async () => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const { count } = await (supabase as any)
                .from('scheduling_requests')
                .select('id', { count: 'exact', head: true })
                .eq('clinic_id', clinicId)
                .eq('status', 'pending')
            return count ?? 0
        },
    })
    // "Hoy" en la zona de la clínica — nunca derivar de toISOString() (bug UTC recurrente).
    const todayLocalStr = new Date().toLocaleDateString('sv-SE', { timeZone: timezone || 'America/Santiago' })

    // ¿La clínica tiene un canal de WhatsApp conectado? Sin él, el envío por API
    // falla y el botón de recordatorio cae al link wa.me.
    const [hasWhatsAppChannel, setHasWhatsAppChannel] = useState(true)

    useEffect(() => {
        if (!clinicId) { setRouteSectors(null); setCoordinatorApproval(false); return }
        let cancelled = false

        const fetchRoutingMode = async () => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const { data } = await (supabase as any)
                .from('clinic_settings')
                .select('logistics_config, business_model, scheduling_mode, whatsapp_provider, ycloud_api_key, ycloud_phone_number, meta_access_token, meta_phone_number_id, meta_waba_id')
                .eq('id', clinicId)
                .maybeSingle()
            if (cancelled) return

            // El flujo de coordinación solo tiene sentido con atención a domicilio.
            setCoordinatorApproval(
                data?.scheduling_mode === 'coordinator_approval' && data?.business_model !== 'physical'
            )

            // Mismo criterio que cron-process-reminders (hasMetaChannel / hasYCloudChannel).
            const hasMeta = data?.whatsapp_provider === 'meta'
                && !!data?.meta_access_token && !!data?.meta_phone_number_id && !!data?.meta_waba_id
            const hasYCloud = !!data?.ycloud_api_key && !!data?.ycloud_phone_number
            setHasWhatsAppChannel(hasMeta || hasYCloud)

            const cfg = (data?.logistics_config || {}) as any
            if (cfg.routing_mode !== 'mobile_sectors') { setRouteSectors(null); return }
            // Sectores configurables desde logistics_config; default = Linares/Talca.
            const sectors = Array.isArray(cfg.sectors) && cfg.sectors.length > 0
                ? cfg.sectors.filter((s: unknown) => typeof s === 'string')
                : ['Linares', 'Talca']
            setRouteSectors(sectors)
        }

        fetchRoutingMode()
        return () => { cancelled = true }
    }, [clinicId])

    // Hour Blocking state
    const [showActionChoiceModal, setShowActionChoiceModal] = useState(false)
    const [selectedSlot, setSelectedSlot] = useState<{ start: Date; end: Date } | null>(null)
    const [showBlockModal, setShowBlockModal] = useState(false)
    const [blockError, setBlockError] = useState<string | null>(null)
    const [blockForm, setBlockForm] = useState({ date: '', time: '', duration: 60, reason: '' })

    /** Abre el modal de bloqueo precargado con una fecha/hora concreta. */
    const openBlockModal = (start: Date) => {
        setBlockForm({
            date: format(start, 'yyyy-MM-dd'),
            time: format(start, 'HH:mm'),
            duration: 60,
            reason: '',
        })
        setBlockError(null)
        setShowBlockModal(true)
    }

    // Sincronizar servicios seleccionados cuando el modal abre (edición) o cierra
    useEffect(() => {
        if (showModal && editingId) {
            const appt = appointments.find(a => a.id === editingId)
            if (appt?.service) {
                setSelectedServices(appt.service.split(' + ').filter(s => s.trim()))
            }
        } else if (!showModal) {
            setSelectedServices([])
            setServiceDropdownVal('')
        }
    }, [showModal, editingId])

    // Fetch Google Calendar Events via Edge Function
    const fetchGoogleEvents = async () => {
        // Disabled by user request
        return
    }

    // La carga real ahora la manejan los 5 useQuery de arriba (con caché entre
    // navegaciones). Este efecto solo controla la pantalla de splash inicial:
    // se apaga apenas termina la primera carga (o si no hay clínica que cargar).
    useEffect(() => {
        if (!authLoading) {
            if (!profile?.clinic_id || !dataLoading) {
                setInitializing(false)
            }
        }
    }, [authLoading, profile?.clinic_id, dataLoading])

    // Safety timeout to prevent infinite white screen
    useEffect(() => {
        const timer = setTimeout(() => {
            if (initializing) {
                console.warn('Initialization timeout - forcing UI')
                setInitializing(false)
            }
        }, 5000)
        return () => clearTimeout(timer)
    }, [initializing])

    useEffect(() => {
        if (session?.user) {
            fetchGoogleEvents()
        }
    }, [session?.user?.id])

    const filteredAppointments = React.useMemo(() => {
        if (!Array.isArray(appointments)) return []
        
        return appointments.filter((appointment) => {
            if (!appointment) return false

            const patientName = appointment.patient_name || ''
            const serviceName = appointment.service || ''
            const phoneVal = appointment.phone_number || ''

            const matchesSearch =
                patientName.toLowerCase().includes(searchQuery.toLowerCase()) ||
                serviceName.toLowerCase().includes(searchQuery.toLowerCase()) ||
                phoneVal.includes(searchQuery)

            const matchesTab = activeTab === 'all' || appointment.status === activeTab

            // Professional filter
            let matchesProfessional = true;
            if (isProfessional) {
                matchesProfessional = appointment.professional_id === member?.id;
            } else {
                matchesProfessional = professionalFilter === 'all' || appointment.professional_id === professionalFilter;
            }

            // Date filter logic
            const appointmentDate = new Date(appointment.appointment_date)
            const today = new Date()
            today.setHours(0, 0, 0, 0)
            const tomorrow = new Date(today)
            tomorrow.setDate(tomorrow.getDate() + 1)
            const weekEnd = new Date(today)
            weekEnd.setDate(weekEnd.getDate() + 7)
            const monthStart = new Date(today.getFullYear(), today.getMonth(), 1)
            const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59)

            let matchesDate = true
            if (dateFilter === 'today') {
                const appointmentDay = new Date(appointmentDate)
                appointmentDay.setHours(0, 0, 0, 0)
                matchesDate = appointmentDay.getTime() === today.getTime()
            } else if (dateFilter === 'tomorrow') {
                const appointmentDay = new Date(appointmentDate)
                appointmentDay.setHours(0, 0, 0, 0)
                matchesDate = appointmentDay.getTime() === tomorrow.getTime()
            } else if (dateFilter === 'week') {
                matchesDate = appointmentDate >= today && appointmentDate <= weekEnd
            } else if (dateFilter === 'month') {
                matchesDate = appointmentDate >= monthStart && appointmentDate <= monthEnd
            }

            return matchesSearch && matchesTab && matchesDate && matchesProfessional
        })
    }, [appointments, searchQuery, activeTab, isProfessional, member?.id, professionalFilter, dateFilter])

    // Map appointments to calendar events (excluding cancelled ones for visual clarity)
    const mappedAppointments = React.useMemo(() => {
        if (!Array.isArray(appointments)) return []

        return appointments
            .filter(apt => apt && apt.status !== 'cancelled' && apt.appointment_date)
            .map(apt => {
                try {
                    let start: Date

                    const datePart = apt.appointment_date.includes('T') 
                        ? apt.appointment_date.split('T')[0] 
                        : apt.appointment_date.split(' ')[0]

                    const hasExplicitTime = apt.appointment_time && 
                                          apt.appointment_time !== '00:00' && 
                                          apt.appointment_time !== '00:00:00';

                    if (hasExplicitTime) {
                        const timeStr = apt.appointment_time || '00:00'
                        const [hour, minute] = timeStr.split(':').map(p => p.padStart(2, '0'))
                        start = new Date(`${datePart}T${hour}:${minute}:00`)
                    } else {
                        start = new Date(apt.appointment_date)
                    }

                    if (isNaN(start.getTime())) return null

                    const service = services.find(s => s.name === apt.service)
                    const duration = apt.duration_minutes || (service ? service.duration : 60)
                    const end = new Date(start.getTime() + (duration * 60 * 1000))

                    const prof = apt.professional_id ? professionals.find(p => p.member_id === apt.professional_id) : null

                    return {
                        id: apt.id,
                        title: `${apt.patient_name} - ${apt.service}${apt.address ? ` (${apt.address})` : ''}`,
                        start,
                        end,
                        resource: {
                            type: 'local',
                            ...apt,
                            professionalColor: prof?.color || undefined,
                            professionalName: prof ? `${prof.first_name || ''} ${prof.last_name || ''}`.trim() : undefined
                        }
                    }
                } catch (err) {
                    console.error('Error mapping appointment for calendar:', apt.id, err)
                    return null
                }
            }).filter(Boolean) as CalendarEvent[]
    }, [appointments, services, professionals])

    if (initializing) {
        return (
            <div className="flex items-center justify-center h-screen bg-ivory">
                <div className="flex flex-col items-center gap-4">
                    <Loader2 className="w-10 h-10 text-emerald-500 animate-spin" />
                    <p className="text-emerald-900/60 font-medium animate-pulse">Cargando Vetly...</p>
                </div>
            </div>
        )
    }

    if (dataLoading) {
        return (
            <div className="flex items-center justify-center min-h-[400px]">
                <Loader2 className="w-8 h-8 animate-spin text-primary-500" />
            </div>
        )
    }

    // Update appointment status
    const updateAppointmentStatus = async (id: string, newStatus: 'pending' | 'confirmed' | 'cancelled' | 'completed') => {
        const appointment = appointments.find(a => a.id === id)
        if (!appointment) return

        if (newStatus === 'completed') {
            const ok = confirm(
                `¿Marcar la cita de ${appointment.patient_name} como completada?\n\n` +
                `El tutor y la mascota se agregarán automáticamente a la base de datos si no existen todavía.`
            )
            if (!ok) return
        }

        try {
            queryClient.setQueryData<Appointment[]>(['appointments', clinicIdForQueries], (old) =>
                (old || []).map(a => a.id === id ? { ...a, status: newStatus } : a)
            )

            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const { error, data } = await (supabase as any)
                .from('appointments')
                .update({ status: newStatus })
                .eq('id', id)
                .select()

            if (error) {
                console.error('Error updating status in DB:', error)
                throw error
            }

            console.log('Status updated successfully:', data)

            // Completar una cita crea tutor + mascota por trigger: refrescar esas listas.
            if (newStatus === 'completed') {
                queryClient.invalidateQueries({ queryKey: ['appointments-tutors', clinicIdForQueries] })
                queryClient.invalidateQueries({ queryKey: ['unified-contacts', clinicIdForQueries] })
                queryClient.invalidateQueries({ queryKey: ['patients-with-tutor', clinicIdForQueries] })
                queryClient.invalidateQueries({ queryKey: ['patients', clinicIdForQueries] })
            }

            // Sync with Google Calendar on cancel
            if (newStatus === 'cancelled' && appointment?.google_event_id) {
                supabase.functions.invoke('delete-google-event', {
                    body: { google_event_id: appointment.google_event_id }
                }).then(({ error }) => {
                    if (error) console.error('Error deleting Google event:', error)
                }).catch(err => console.error('Error deleting Google event:', err))
            }

        } catch (error: any) {
            console.error('Error updating status:', error)
            const errorMsg = error.message || 'Error desconocido'
            if (errorMsg.includes('payment_status') || errorMsg.includes('patients_clinic_phone_key')) {
                alert(`Error de base de datos: Es necesario aplicar las actualizaciones de base de datos pendientes (Script SQL) para confirmar citas.\n\nDetalle: ${errorMsg}`)
            } else {
                alert(`Error al actualizar el estado: ${errorMsg}`)
            }
            queryClient.invalidateQueries({ queryKey: ['appointments', clinicIdForQueries] })
        }
    }


    // Send WhatsApp Reminder
    //
    // Sin canal de WhatsApp conectado (el caso de toda clínica en Core recién
    // dada de alta), `send-whatsapp-reminder` falla: requiere credenciales de
    // Meta/YCloud y plantillas aprobadas. En ese caso se abre el chat con el
    // mensaje pre-escrito, que funciona desde el día uno y no cuesta nada.
    const handleSendReminder = async (appointment: any) => {
        const phone = (appointment.phone_number || '').replace(/\D/g, '')

        if (!hasWhatsAppChannel) {
            if (phone.length < 7) {
                alert('Esta cita no tiene un teléfono válido.')
                return
            }
            const fecha = new Date(appointment.appointment_date).toLocaleDateString('es-CL', {
                weekday: 'long', day: 'numeric', month: 'long', timeZone: timezone || 'America/Santiago',
            })
            const hora = new Date(appointment.appointment_date).toLocaleTimeString('es-CL', {
                hour: '2-digit', minute: '2-digit', timeZone: timezone || 'America/Santiago',
            })
            const msg = `Hola ${appointment.tutor_name || ''}! Te recordamos la cita de ${appointment.patient_name || 'tu mascota'} para ${appointment.service || 'su visita'} el ${fecha} a las ${hora}.`.replace(/\s+/g, ' ').trim()

            // Abrir antes de cualquier await para que el navegador no lo trate como popup.
            window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer')

            const { error } = await (supabase as any).from('reminder_logs').insert({
                clinic_id: clinicId,
                appointment_id: appointment.id,
                type: 'manual_wa',
                phone_number: phone,
                status: 'sent',
                sent_at: new Date().toISOString(),
            })
            if (error) console.error('Error registrando el recordatorio manual:', error)
            return
        }

        if (!confirm(`¿Enviar recordatorio a ${appointment.patient_name}?`)) return

        try {
            const { error } = await supabase.functions.invoke('send-whatsapp-reminder', {
                body: { appointment_id: appointment.id }
            })

            if (error) throw error

            alert('Recordatorio enviado correctamente')
        } catch (error: any) {
            console.error('Error sending reminder:', error)
            alert('Error al enviar recordatorio: ' + (error.message || 'Desconocido'))
        }
    }

    // Send Satisfaction Survey
    const handleSendSurvey = async (appointment: Appointment) => {
        if (!confirm(`¿Enviar encuesta de satisfacción a ${appointment.patient_name}?`)) return

        try {
            const { error } = await supabase.functions.invoke('send-whatsapp-survey', {
                body: { appointment_id: appointment.id }
            })

            if (error) throw error

            alert('Encuesta enviada correctamente')
        } catch (error: any) {
            console.error('Error sending survey:', error)
            alert('Error al enviar encuesta: ' + (error.message || 'Desconocido'))
        }
    }




    const handleTutorInputChange = (value: string) => {
        setNewAppointment({ ...newAppointment, tutor_name: value, tutor_id: null })
        
        const query = value.toLowerCase().trim()
        if (query.length > 0) {
            const filtered = (tutors || []).filter((t: any) => {
                const name = (t.name || '').toLowerCase().trim()
                if (!name) return false
                // Match if name starts with query or any word in name starts with query
                const parts = name.split(/\s+/).filter((p: string) => p.length > 0)
                return parts.some((part: string) => part.startsWith(query))
            }).slice(0, 5) // Limit to top 5 results
            setFilteredTutors(filtered)
            setShowTutorAutocomplete(true)
        } else {
            setFilteredTutors([])
            setShowTutorAutocomplete(false)
        }
    }

    const handleTutorSelect = (tutor: any) => {
        // Only use the tutor ID if it's a valid UUID (not a historical placeholder)
        const isValidUuid = tutor.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tutor.id)
        setNewAppointment({
            ...newAppointment,
            tutor_name: tutor.name || '',
            phone_number: tutor.phone_number || '',
            email: tutor.email || '',
            address: tutor.address || '',
            tutor_id: isValidUuid ? tutor.id : null,
            patient_name: '',
            pet_id: null
        })
        setShowTutorAutocomplete(false)
    }

    const handlePatientInputChange = (value: string) => {
        setNewAppointment({ ...newAppointment, patient_name: value, pet_id: null })
        
        const query = value.toLowerCase().trim()
        if (query.length > 0 && newAppointment.tutor_id) {
            const filtered = (patients || []).filter((p: any) => {
                if (p.tutor_id !== newAppointment.tutor_id) return false
                const name = (p.name || '').toLowerCase().trim()
                if (!name) return false
                const parts = name.split(/\s+/).filter((pPart: string) => pPart.length > 0)
                return parts.some((part: string) => part.startsWith(query))
            }).slice(0, 5)
            setFilteredPatients(filtered)
            setShowPatientAutocomplete(true)
        } else {
            setFilteredPatients([])
            setShowPatientAutocomplete(false)
        }
    }

    const handlePatientSelect = (patient: any) => {
        setNewAppointment({
            ...newAppointment,
            patient_name: patient.name || '',
            pet_id: patient.id
        })
        setShowPatientAutocomplete(false)
    }

    const handleSaveAppointment = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!user || !profile) return

        setSaving(true)
        try {
            // Construct Date from local inputs to get correct UTC time
            const [year, month, day] = newAppointment.appointment_date.split('-').map(Number)
            const [hours, minutes] = newAppointment.appointment_time.split(':').map(Number)
            const localDate = new Date(year, month - 1, day, hours, minutes)
            const appointmentDate = localDate.toISOString()

            // Normalize phone: strip all non-digit chars so YCloud button replies match
            const normalizedPhone = (newAppointment.phone_number || '').replace(/\D/g, '')

            // El nombre del paciente NUNCA debe quedar vacío: los recordatorios usan
            // este campo como parámetro de plantilla y Meta rechaza plantillas con
            // parámetros vacíos (errorCode 131008). Fallback consistente con tutor_name.
            const safePatientName = (newAppointment.patient_name || '').trim() || 'Sin nombre'
            const safeEmail = (newAppointment.email || '').trim() || null

            // Si no se eligió tutor/mascota del buscador, se enlazan igual por teléfono
            // (tutor ya registrado) y por nombre (mascota de ese tutor).
            const autoLinks = resolveApptLinks({ tutor_id: newAppointment.tutor_id, pet_id: newAppointment.pet_id, phone_number: normalizedPhone, patient_name: safePatientName })
            const linkTutorId = newAppointment.tutor_id || autoLinks.tutorId
            const linkPetId = newAppointment.pet_id || (linkTutorId === autoLinks.tutorId ? autoLinks.petId : null)

            let appointmentId = editingId
            let googleEventId = null

            if (editingId) {
                // UPDATE existing appointment
                const updateData = {
                    patient_name: safePatientName,
                    tutor_name: newAppointment.tutor_name,
                    phone_number: normalizedPhone,
                    email: safeEmail,
                    service: selectedServices.join(' + '),
                    appointment_date: appointmentDate,
                    notes: newAppointment.notes,
                    professional_id: (newAppointment.professional_id && newAppointment.professional_id.length > 20) ? newAppointment.professional_id : null,
                    address: newAppointment.address,
                    address_references: newAppointment.address_references,
                    tutor_id: linkTutorId,
                    pet_id: linkPetId
                }
                
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const { error } = await (supabase as any)
                    .from('appointments')
                    .update(updateData)
                    .eq('id', editingId)
                    .select()

                if (error) throw error

                // Get the existing google_event_id to update it
                const existingAppt = appointments.find(a => a.id === editingId)
                googleEventId = existingAppt?.google_event_id

            } else {
                // CREATE new appointment
                const appointmentData = {
                    clinic_id: profile.clinic_id,
                    patient_name: safePatientName,
                    tutor_name: newAppointment.tutor_name,
                    phone_number: normalizedPhone,
                    email: safeEmail,
                    service: selectedServices.join(' + '),
                    appointment_date: appointmentDate,
                    status: 'pending',
                    notes: newAppointment.notes,
                    professional_id: (newAppointment.professional_id && newAppointment.professional_id.length > 20) ? newAppointment.professional_id : null,
                    address: newAppointment.address,
                    address_references: newAppointment.address_references,
                    tutor_id: linkTutorId,
                    pet_id: linkPetId
                }

                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const { data, error } = await (supabase as any)
                    .from('appointments')
                    .insert([appointmentData])
                    .select()
                    .single()

                if (error) throw error
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                appointmentId = (data as any).id

                // Reporta la conversión a Meta CAPI si el tutor llegó desde un anuncio C2W.
                // El webhook solo dispara Purchase cuando agenda el AI agent; con el agente
                // apagado las citas cargadas a mano dejaban a Meta sin ninguna señal de
                // conversión. La edge function valida el ctwa_clid y es idempotente por tutor,
                // así que acá no hace falta filtrar. Fire-and-forget: no debe frenar el guardado.
                if (normalizedPhone) {
                    void supabase.functions
                        .invoke('meta-capi-purchase', {
                            body: {
                                clinic_id: profile.clinic_id,
                                phone_number: normalizedPhone,
                                service_name: selectedServices.join(' + '),
                            },
                        })
                        .catch(() => { /* el tracking no debe romper el flujo de agenda */ })
                }
            }

            // El correo queda guardado en la cita, y se propaga a la ficha del
            // tutor para que aparezca como dato de contacto (TutorDetails/Tutors).
            if (safeEmail && linkTutorId) {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                void (supabase as any)
                    .from('tutors')
                    .update({ email: safeEmail })
                    .eq('id', linkTutorId)
                    .then(({ error: tutorEmailError }: { error: unknown }) => {
                        if (tutorEmailError) console.error('Error syncing tutor email:', tutorEmailError)
                    })
            }

            // Sync with Google Calendar (Create or Update) — en segundo plano, sin bloquear
            // el cierre del modal. Antes esto se esperaba (await) antes de continuar: un cold
            // start de la edge function + el round trip a la API de Google fácilmente sumaba
            // 3-5 segundos de "Guardando..." sin ninguna razón visible para quien agenda.
            let durationMinutes = 60
            const totalDuration = selectedServices.reduce((sum, svcName) => {
                const svcObj = services.find(s => s.name === svcName)
                return sum + (svcObj ? svcObj.duration : 0)
            }, 0)
            if (totalDuration > 0) durationMinutes = totalDuration

            const endDate = new Date(new Date(appointmentDate).getTime() + durationMinutes * 60 * 1000).toISOString()

            void (async () => {
                try {
                    if (editingId && googleEventId) {
                        // Update Google Event
                        const { error: googleError } = await supabase.functions.invoke('update-google-event', {
                            body: {
                                google_event_id: googleEventId,
                                title: `${newAppointment.patient_name} - ${newAppointment.service}`,
                                description: newAppointment.notes,
                                start: appointmentDate,
                                end: endDate
                            }
                        })

                        if (googleError) {
                            console.error('Error syncing update to Google Calendar:', googleError)
                        } else {
                            console.log('Google Calendar event updated')
                        }
                    } else if (!editingId || (editingId && !googleEventId)) {
                        const { data: googleData, error: googleError } = await supabase.functions.invoke('create-google-event', {
                            body: {
                                title: `${newAppointment.patient_name} - ${newAppointment.service}`,
                                description: newAppointment.notes,
                                start: appointmentDate,
                                end: endDate,
                            },
                        })

                        if (googleError) {
                            // This handles network/transport errors (like offline or CORS)
                            console.error('Network/Transport error creating Google Calendar event:', googleError)
                        } else if (!googleData?.success) {
                            // This handles API/Logical errors returned as 200 OK { success: false }
                            console.error('Logic error creating Google Calendar event:', googleData)
                        } else if (googleData?.event_id && appointmentId) {
                            // eslint-disable-next-line @typescript-eslint/no-explicit-any
                            await (supabase as any)
                                .from('appointments')
                                .update({ google_event_id: googleData.event_id })
                                .eq('id', appointmentId)

                            console.log('Synced with Google Calendar:', googleData.event_id)

                            // Refleja el event_id en el caché ya cargado, sin forzar otro
                            // refetch — evita que una edición rápida de la misma cita dispare
                            // un create-google-event duplicado por no encontrar el event_id.
                            queryClient.setQueryData<Appointment[]>(['appointments', clinicIdForQueries], (old) =>
                                (old || []).map(a => a.id === appointmentId ? { ...a, google_event_id: googleData.event_id } : a)
                            )
                        }
                    }
                } catch (err) {
                    console.error('Error syncing with Google Calendar:', err)
                }
            })()

            setShowModal(false)
            setNewAppointment(INITIAL_FORM_STATE)
            setEditingId(null)

            // Refresh: citas + listas de tutores/pacientes (una cita puede crear un tutor
            // nuevo, y sin invalidar no aparecía en Tutores/Citas hasta 5 min después).
            queryClient.invalidateQueries({ queryKey: ['appointments', clinicIdForQueries] })
            queryClient.invalidateQueries({ queryKey: ['appointments-tutors', clinicIdForQueries] })
            queryClient.invalidateQueries({ queryKey: ['unified-contacts', clinicIdForQueries] })

        } catch (error: any) {
            console.error('Error creating appointment:', error)
            alert('No pudimos crear la cita: ' + (error.message || 'Error de conexión o base de datos'))
        } finally {
            setSaving(false)
        }
    }

    const handleDeleteAppointment = async (appointment: Appointment) => {
        if (!confirm('¿Estás seguro de que quieres eliminar esta cita?')) return

        try {
            // 1. Delete from Supabase
            const { error } = await supabase
                .from('appointments')
                .delete()
                .eq('id', appointment.id)

            if (error) throw error

            // 2. Remove from local state immediately (functional update)
            queryClient.setQueryData<Appointment[]>(['appointments', clinicIdForQueries], (old) =>
                (old || []).filter(a => a.id !== appointment.id)
            )

            // 3. Delete from Google Calendar if linked
            if (appointment.google_event_id) {
                supabase.functions.invoke('delete-google-event', {
                    body: { google_event_id: appointment.google_event_id }
                }).then(({ error: gErr }) => {
                    if (gErr) console.error('Error deleting Google event:', gErr)
                    else console.log('Google event deleted')
                }).catch(err => console.error('Error deleting Google event:', err))
            }

        } catch (error) {
            console.error('Error deleting appointment:', error)
            alert('Error al eliminar la cita de la base de datos.')
        }
    }


    /**
     * Crea el bloqueo de agenda. Antes el botón "Bloquear" del banner abría el
     * modal de Nueva Cita precargado con service='Bloqueo', pero ese modal exige
     * al menos un servicio del catálogo (`selectedServices`) para habilitar el
     * botón de guardar — y "Bloqueo" no existe en `clinic_services`. El bloqueo
     * quedaba imposible de crear por esa vía. Ahora ambos caminos (banner y
     * calendario) pasan por este handler con su propio modal.
     */
    const handleBlockSchedule = async () => {
        if (!profile?.clinic_id) {
            setBlockError('No se pudo determinar la clínica activa. Recarga la página e intenta de nuevo.')
            return
        }
        if (!blockForm.date || !blockForm.time) {
            setBlockError('Indica la fecha y la hora del bloqueo.')
            return
        }

        setSaving(true)
        setBlockError(null)
        try {
            const [year, month, day] = blockForm.date.split('-').map(Number)
            const [hours, minutes] = blockForm.time.split(':').map(Number)
            const startDate = new Date(year, month - 1, day, hours, minutes)

            const { data, error } = await (supabase as any)
                .from('appointments')
                .insert({
                    clinic_id: profile.clinic_id,
                    patient_name: 'Bloqueo de Agenda',
                    tutor_name: 'Sistema',
                    phone_number: '000000000',
                    service: 'Bloqueo',
                    status: 'confirmed',
                    appointment_date: startDate.toISOString(),
                    duration_minutes: blockForm.duration,
                    notes: blockForm.reason.trim() || 'Horario bloqueado manualmente desde la agenda.'
                })
                .select()
                .single()

            if (error) throw error

            if (data) {
                queryClient.setQueryData<Appointment[]>(['appointments', clinicIdForQueries], (old) => [data, ...(old || [])])
                setShowBlockModal(false)
                setShowActionChoiceModal(false)
                setSelectedSlot(null)
            }
        } catch (error) {
            console.error('Error blocking schedule:', error)
            setBlockError(error instanceof Error ? error.message : 'No se pudo bloquear el horario.')
        } finally {
            setSaving(false)
        }
    }


    const getTabCount = (tabId: string) => {
        if (tabId === 'all') return appointments.length
        return appointments.filter((a) => a.status === tabId).length
    }

    const formatDate = (date: string) => {
        const d = new Date(date)
        return d.toLocaleDateString('es-MX', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
        })
    }

    const formatTime = (date: string) => {
        const d = new Date(date)
        return d.toLocaleTimeString('es-MX', {
            hour: '2-digit',
            minute: '2-digit',
        })
    }

    const getStatusIcon = (status: string) => {
        switch (status) {
            case 'confirmed':
                return <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            case 'pending':
                return <AlertCircle className="w-4 h-4 text-amber-600" />
            case 'cancelled':
                return <XCircle className="w-4 h-4 text-red-600" />
            case 'completed':
                return <CheckCircle2 className="w-4 h-4 text-primary-600" />
            default:
                return null
        }
    }





    return (
        <>
        <div className="space-y-6 animate-fade-in pb-20">
            {/* Banner */}
            <div className="bg-gradient-to-br from-primary-500 to-primary-700 rounded-2xl overflow-hidden shadow-soft-md">
                <div className="p-5 sm:p-8">
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4">
                        <div className="flex-1 min-w-0">
                            <p className="text-xs font-black uppercase tracking-widest text-primary-200 mb-1.5">Clínica</p>
                            <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight text-white">
                                {isProfessional
                                    ? `Mis Citas — ${profile?.full_name || 'Personal'}`
                                    : professionalFilter === 'all'
                                        ? 'Agenda de la Clínica'
                                        : `Agenda — ${professionals.find(p => p.member_id === professionalFilter)?.first_name || ''}`}
                            </h1>
                            <p className="text-xs sm:text-sm text-primary-100/80 font-light mt-1">
                                {isProfessional ? 'Tu agenda personal de consultas y seguimientos.' : 'Consultas, cirugías y seguimientos de toda la clínica.'}
                            </p>
                        </div>
                        <div className="hidden sm:flex w-12 h-12 bg-white/15 rounded-2xl items-center justify-center shrink-0">
                            <CalendarIcon className="w-6 h-6 text-white" />
                        </div>
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mt-5 sm:mt-6 pt-4 sm:pt-5 border-t border-white/10">
                        <div className="flex items-center gap-4 sm:gap-6 flex-wrap">
                            <div>
                                <p className="text-2xl font-black text-white">
                                    {appointments.filter(a => new Date(a.appointment_date).toDateString() === new Date().toDateString()).length}
                                </p>
                                <p className="text-xs font-black text-primary-200 uppercase tracking-widest mt-0.5">Hoy</p>
                            </div>
                            <div className="w-px h-8 bg-white/15" />
                            <div>
                                <p className="text-2xl font-black text-white">
                                    {appointments.filter(a => a.status === 'pending').length}
                                </p>
                                <p className="text-xs font-black text-primary-200 uppercase tracking-widest mt-0.5">Pendientes</p>
                            </div>
                            <div className="w-px h-8 bg-white/15" />
                            <div>
                                <p className="text-2xl font-black text-white">
                                    {appointments.filter(a => a.status === 'confirmed').length}
                                </p>
                                <p className="text-xs font-black text-primary-200 uppercase tracking-widest mt-0.5">Confirmadas</p>
                            </div>
                            <div className="w-px h-8 bg-white/15" />
                            <div>
                                <p className="text-2xl font-black text-white">
                                    {appointments.filter(a => a.status === 'completed').length}
                                </p>
                                <p className="text-xs font-black text-primary-200 uppercase tracking-widest mt-0.5">Completadas</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <button
                                onClick={() => setViewMode(viewMode === 'list' ? 'calendar' : 'list')}
                                className="flex items-center gap-1.5 bg-white/15 hover:bg-white/25 text-white font-bold text-sm px-3 py-2 rounded-xl transition-colors"
                            >
                                {viewMode === 'list' ? <CalendarIcon className="w-4 h-4" /> : <LayoutList className="w-4 h-4" />}
                                <span>{viewMode === 'list' ? 'Calendario' : 'Lista'}</span>
                            </button>
                            {!isProfessional && (
                                <>
                                    <button
                                        onClick={() => openBlockModal(new Date())}
                                        className="flex items-center gap-1.5 bg-white/15 hover:bg-white/25 text-white font-bold text-sm px-3 py-2 rounded-xl transition-colors"
                                    >
                                        <XCircle className="w-4 h-4" />
                                        Bloquear
                                    </button>
                                    <button
                                        onClick={() => {
                                            const now = new Date()
                                            setNewAppointment({
                                                ...INITIAL_FORM_STATE,
                                                appointment_date: format(now, 'yyyy-MM-dd'),
                                                appointment_time: format(now, 'HH:00'),
                                            })
                                            setShowModal(true)
                                        }}
                                        className="flex items-center gap-1.5 bg-white text-primary-700 font-bold text-sm px-3 py-2 rounded-xl hover:bg-primary-50 transition-colors shadow-sm whitespace-nowrap"
                                    >
                                        <Plus className="w-4 h-4" />
                                        Nueva Cita
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            <GuideBox title="Control de Agenda" summary="Cómo confirmar, reagendar y cancelar citas.">
                <div className="space-y-4">
                    <p>Aprende a gestionar tu agenda de forma más eficiente:</p>
                    <ul className="list-disc pl-5 space-y-2">
                        <li><strong>Vistas Dinámicas:</strong> Alterna entre formato de "Lista" para seguimientos rápidos y "Calendario" para ver tu disponibilidad semanal.</li>
                        <li><strong>Integración con CRM:</strong> Al marcar una cita como completada, podrás agregar notas a la ficha del paciente automáticamente.</li>
                        <li><strong>Recordatorios WhatsApp:</strong> Envía notificaciones presionando el icono de recordatorio al lado de cada cita agendada.</li>
                    </ul>
                </div>
            </GuideBox>

            {/* Selector de sección — solo con modo coordinadora */}
            {showSectionTabs && (
                <div className="flex gap-2">
                    {([
                        { id: 'appointments', label: 'Citas' },
                        { id: 'requests', label: 'Solicitudes de agenda' },
                    ] as const).map(s => (
                        <button
                            key={s.id}
                            onClick={() => changeSection(s.id)}
                            className={cn(
                                'flex items-center gap-2 px-4 py-2.5 rounded-soft text-sm font-bold transition-colors border',
                                section === s.id
                                    ? 'bg-primary-500 text-white border-primary-500'
                                    : 'bg-white text-charcoal/60 border-silk-beige hover:text-charcoal'
                            )}
                        >
                            {s.label}
                            {s.id === 'requests' && pendingRequestsCount > 0 && (
                                <span className={cn(
                                    'min-w-5 h-5 px-1.5 rounded-full flex items-center justify-center text-xs font-black',
                                    section === 'requests' ? 'bg-white/25 text-white' : 'bg-amber-500 text-white'
                                )}>
                                    {pendingRequestsCount}
                                </span>
                            )}
                        </button>
                    ))}
                </div>
            )}

            {/* Solicitudes esperando que la coordinadora defina horarios */}
            {showSectionTabs && section === 'requests' && clinicId && (
                <SchedulingRequestsPanel clinicId={clinicId} />
            )}

            {/* Plan de ruta — solo sin modo coordinadora (ambos mecanismos a la vez pueden contradecirse) */}
            {!isProfessional && !coordinatorApproval && routeSectors && routeSectors.length > 0 && clinicId && (
                <RoutePlanPanel
                    clinicId={clinicId}
                    sectors={routeSectors}
                    todayStr={todayLocalStr}
                />
            )}

            {showAgenda && (<>
            {/* Filters */}
            <div className="card-soft p-4">
                <div className="flex flex-wrap items-center gap-4">
                    {/* Search */}
                    <div className="flex-1 w-full min-w-[200px] sm:min-w-0 relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-charcoal/40" />
                        <input
                            type="text"
                            placeholder="Buscar por nombre, servicio o teléfono..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full pl-10 pr-4 py-2.5 bg-ivory border border-silk-beige rounded-soft text-sm placeholder:text-charcoal/40 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
                        />
                    </div>

                    {/* Date Filter */}
                    <div className="relative">
                        <button
                            onClick={() => setShowDatePicker(!showDatePicker)}
                            className={cn(
                                "flex items-center gap-2 px-4 py-2.5 border rounded-soft text-sm transition-colors",
                                dateFilter !== 'all'
                                    ? "bg-primary-50 border-primary-300 text-primary-700"
                                    : "bg-ivory border-silk-beige text-charcoal/70 hover:bg-silk-beige/50"
                            )}
                        >
                            <Calendar className="w-4 h-4" />
                            {dateFilter === 'all' ? 'Fecha' :
                                dateFilter === 'today' ? 'Hoy' :
                                dateFilter === 'tomorrow' ? 'Mañana' :
                                dateFilter === 'week' ? 'Esta Semana' : 'Este Mes'}
                        </button>

                        {showDatePicker && (
                            <div className="absolute top-full left-0 mt-2 bg-white rounded-soft shadow-premium-lg border border-silk-beige py-2 min-w-[150px] z-10">
                                <button
                                    onClick={() => { setDateFilter('all'); setShowDatePicker(false); }}
                                    className={cn(
                                        "w-full px-4 py-2 text-left text-sm hover:bg-ivory transition-colors",
                                        dateFilter === 'all' && "bg-primary-50 text-primary-700"
                                    )}
                                >
                                    Todas las fechas
                                </button>
                                <button
                                    onClick={() => { setDateFilter('today'); setShowDatePicker(false); }}
                                    className={cn(
                                        "w-full px-4 py-2 text-left text-sm hover:bg-ivory transition-colors",
                                        dateFilter === 'today' && "bg-primary-50 text-primary-700"
                                    )}
                                >
                                    Hoy
                                </button>
                                <button
                                    onClick={() => { setDateFilter('tomorrow'); setShowDatePicker(false); }}
                                    className={cn(
                                        "w-full px-4 py-2 text-left text-sm hover:bg-ivory transition-colors",
                                        dateFilter === 'tomorrow' && "bg-primary-50 text-primary-700"
                                    )}
                                >
                                    Mañana
                                </button>
                                <button
                                    onClick={() => { setDateFilter('week'); setShowDatePicker(false); }}
                                    className={cn(
                                        "w-full px-4 py-2 text-left text-sm hover:bg-ivory transition-colors",
                                        dateFilter === 'week' && "bg-primary-50 text-primary-700"
                                    )}
                                >
                                    Esta Semana
                                </button>
                                <button
                                    onClick={() => { setDateFilter('month'); setShowDatePicker(false); }}
                                    className={cn(
                                        "w-full px-4 py-2 text-left text-sm hover:bg-ivory transition-colors",
                                        dateFilter === 'month' && "bg-primary-50 text-primary-700"
                                    )}
                                >
                                    Este Mes
                                </button>
                            </div>
                        )}
                    </div>


                    {/* Sync Button - Disabled by user request */}
                    {/* <button
                        onClick={() => setShowSettingsModal(true)}
                        className={cn(
                            "flex items-center gap-2 px-4 py-2.5 border rounded-soft text-sm transition-colors",
                            googleEvents.length > 0
                                ? "bg-white border-silk-beige text-charcoal hover:bg-silk-beige/50"
                                : "bg-ivory border-silk-beige text-charcoal/70 hover:bg-silk-beige/50"
                        )}
                        title="Configurar Sincronización"
                    >
                        <RefreshCw className={cn("w-4 h-4", isSyncing && "animate-spin")} />
                        <span className="hidden sm:inline">Sync</span>
                        {googleEvents.length > 0 && (
                            <span className="w-2 h-2 rounded-full bg-emerald-500" />
                        )}
                    </button> */}

                    {/* View Toggle */}
                    <div className="flex bg-ivory border border-silk-beige rounded-soft p-1">
                        <button
                            onClick={() => setViewMode('list')}
                            className={cn(
                                "p-2 rounded-soft transition-all",
                                viewMode === 'list'
                                    ? "bg-white shadow-soft text-primary-600"
                                    : "text-charcoal/40 hover:text-charcoal"
                            )}
                            title="Vista de Lista"
                        >
                            <LayoutList className="w-4 h-4" />
                        </button>
                        <button
                            onClick={() => setViewMode('calendar')}
                            className={cn(
                                "p-2 rounded-soft transition-all",
                                viewMode === 'calendar'
                                    ? "bg-white shadow-soft text-primary-600"
                                    : "text-charcoal/40 hover:text-charcoal"
                            )}
                            title="Vista de Calendario"
                        >
                            <CalendarIcon className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                {viewMode === 'list' && (
                    <div className="flex gap-2 mt-4 border-t border-silk-beige pt-4 overflow-x-auto pb-2 scrollbar-none">
                        {tabs.map((tab) => (
                            <button
                                key={tab.id}
                                onClick={() => setActiveTab(tab.id)}
                                className={cn(
                                    'whitespace-nowrap flex-shrink-0 flex items-center gap-2 px-4 py-2 rounded-soft text-sm font-medium transition-colors',
                                    activeTab === tab.id
                                        ? 'bg-primary-500 text-white'
                                        : 'text-charcoal/60 hover:bg-silk-beige/50 hover:text-charcoal'
                                )}
                            >
                                {tab.label}
                                <span
                                    className={cn(
                                        'w-5 h-5 rounded-full flex items-center justify-center text-xs flex-shrink-0',
                                        activeTab === tab.id ? 'bg-white/20' : 'bg-silk-beige'
                                    )}
                                >
                                    {getTabCount(tab.id)}
                                </span>
                            </button>
                        ))}
                    </div>
                )}
            </div>
            
            {/* Professional Filter Pills */}
            {!isProfessional && professionals.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-charcoal/40 uppercase tracking-wider mr-1">Profesional:</span>
                    <button
                        onClick={() => setProfessionalFilter('all')}
                        className={cn(
                            'px-4 py-1.5 rounded-full text-xs font-bold transition-all border',
                            professionalFilter === 'all'
                                ? 'bg-primary-500 text-white border-primary-500'
                                : 'bg-white text-charcoal/60 border-silk-beige hover:border-primary-300 hover:text-primary-700'
                        )}
                    >
                        Todos
                    </button>
                    {professionals.map((prof) => (
                        <button
                            key={prof.member_id}
                            onClick={() => setProfessionalFilter(prof.member_id)}
                            className={cn(
                                'flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-bold transition-all border',
                                professionalFilter === prof.member_id
                                    ? 'bg-primary-500 text-white border-primary-500'
                                    : 'bg-white text-charcoal/60 border-silk-beige hover:border-primary-300 hover:text-primary-700'
                            )}
                        >
                            <div
                                className="w-2 h-2 rounded-full flex-shrink-0"
                                style={{ backgroundColor: prof.color || '#0d9488' }}
                            />
                            {prof.first_name || prof.email}
                        </button>
                    ))}
                </div>
            )}

            {viewMode === 'calendar' ? (
                <>
                    {/* Desktop Calendar View */}
                    <div className="hidden md:block">
                        <CalendarView
                            onEditEvent={(event) => {
                                // Check if it's a google event
                                if (event.resource?.type === 'google') {
                                    alert('No se pueden editar eventos de Google directamente desde aquí.')
                                    return
                                }

                                // If it's a block, delete it
                                if (event.resource.patient_name === 'Bloqueo de Agenda') {
                                    handleDeleteAppointment(event.resource)
                                    return
                                }

                                setEditingId(event.id)
                                setNewAppointment({
                                    patient_name: event.resource.patient_name,
                                    tutor_name: event.resource.tutor_name || '',
                                    phone_number: event.resource.phone_number || '',
                                    email: event.resource.email || '',
                                    service: event.resource.service,
                                    appointment_date: format(event.start, 'yyyy-MM-dd'),
                                    appointment_time: format(event.start, 'HH:mm'),
                                    notes: event.resource.notes || '',
                                    professional_id: event.resource.professional_id || '',
                                    address: event.resource.address || '',
                                    address_references: event.resource.address_references || '',
                                    tutor_id: resolveApptLinks(event.resource).tutorId,
                                    pet_id: resolveApptLinks(event.resource).petId
                                })
                                setShowModal(true)
                            }}
                            events={[
                                ...mappedAppointments,
                                // ...googleEvents // Disabled by user request
                            ]}
                            onSelectEvent={(event) => {
                                // Debug log 
                                console.log('Event clicked:', event)

                                // Check if it's a google event to prevent editing (or show info)
                                if (event.resource?.type === 'google') {
                                    console.log('Google event selected, cannot edit directly yet')
                                    return
                                }

                                // Populate form for editing
                                setEditingId(event.id)
                                setNewAppointment({
                                    patient_name: event.resource.patient_name,
                                    tutor_name: event.resource.tutor_name || '',
                                    phone_number: event.resource.phone_number || '',
                                    email: event.resource.email || '',
                                    service: event.resource.service,
                                    appointment_date: format(event.start, 'yyyy-MM-dd'),
                                    appointment_time: format(event.start, 'HH:mm'),
                                    notes: event.resource.notes || '',
                                    professional_id: event.resource.professional_id || '',
                                    address: event.resource.address || '',
                                    address_references: event.resource.address_references || '',
                                    tutor_id: resolveApptLinks(event.resource).tutorId,
                                    pet_id: resolveApptLinks(event.resource).petId
                                })
                                setShowModal(true)
                            }}
                            onSelectSlot={(slotInfo) => {
                                setSelectedSlot(slotInfo)
                                setShowActionChoiceModal(true)
                            }}
                        />
                    </div>

                    {/* Mobile Calendar View (Google Calendar Style) */}
                    <div className="block md:hidden">
                        <MobileCalendarView
                            onChangeStatus={(id, st) => {
                                if (st === 'cancelled' && !confirm('¿Cancelar esta cita?')) return
                                updateAppointmentStatus(id, st)
                            }}
                            events={[
                                ...mappedAppointments,
                            ]}
                            onSelectEvent={(event) => {
                                // Re-use the exact same logic
                                if (event.resource?.type === 'google') {
                                    alert('No se pueden editar eventos de Google directamente desde aquí.')
                                    return
                                }
                                setEditingId(event.id)
                                setNewAppointment({
                                    patient_name: event.resource.patient_name,
                                    tutor_name: event.resource.tutor_name || '',
                                    phone_number: event.resource.phone_number || '',
                                    email: event.resource.email || '',
                                    service: event.resource.service,
                                    appointment_date: format(event.start, 'yyyy-MM-dd'),
                                    appointment_time: format(event.start, 'HH:mm'),
                                    notes: event.resource.notes || '',
                                    professional_id: event.resource.professional_id || '',
                                    address: event.resource.address || '',
                                    address_references: event.resource.address_references || '',
                                    tutor_id: resolveApptLinks(event.resource).tutorId,
                                    pet_id: resolveApptLinks(event.resource).petId
                                })
                                setShowModal(true)
                            }}
                            onSelectSlot={(date) => {
                                setNewAppointment({
                                    ...newAppointment,
                                    appointment_date: date.toISOString().split('T')[0],
                                    appointment_time: '09:00'
                                })
                                // Removed setShowModal(true) to avoid opening unexpectedly on day touches
                            }}
                        />
                    </div>
                </>
            ) : (
                <>
                    {/* Appointments Table (Desktop) */}
                    {/* Barra de scroll horizontal "espejo", siempre visible arriba de la tabla */}
                    <div
                        ref={topScrollRef}
                        onScroll={handleTopScroll}
                        className="hidden md:block overflow-x-auto overflow-y-hidden mb-1"
                        style={{ height: 14 }}
                    >
                        <div ref={topScrollSpacerRef} style={{ height: 1 }} />
                    </div>
                    <div ref={tableScrollRef} onScroll={handleTableScroll} className="card-soft overflow-x-auto hidden md:block">
                        <table className="w-full min-w-[800px]">
                            <thead>
                                <tr className="border-b border-silk-beige bg-ivory/50">
                                    <th className="text-left py-4 px-6 text-sm font-medium text-charcoal/60">Tutor</th>
                                    <th className="text-left py-4 px-6 text-sm font-medium text-charcoal/60">Paciente</th>
                                    <th className="text-left py-4 px-6 text-sm font-medium text-charcoal/60">Servicio</th>
                                    <th className="text-left py-4 px-6 text-sm font-medium text-charcoal/60">Dirección</th>
                                    <th className="text-left py-4 px-6 text-sm font-medium text-charcoal/60">Fecha y Hora</th>
                                    <th className="text-left py-4 px-6 text-sm font-medium text-charcoal/60">Estado</th>
                                    <th className="text-left py-4 pl-2 pr-6 text-sm font-medium text-charcoal/60">Acciones</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredAppointments.map((appointment, index) => (
                                    <tr
                                        key={appointment.id}
                                        className={cn(
                                            'border-b border-silk-beige/50 hover:bg-ivory/50 transition-colors',
                                            index === filteredAppointments.length - 1 && 'border-b-0'
                                        )}
                                    >
                                        <td className="py-4 px-6 text-sm font-medium text-charcoal">
                                            {(() => {
                                                const { tutorId } = resolveApptLinks(appointment)
                                                if (!tutorId) return appointment.tutor_name || 'Desconocido'
                                                return (
                                                    <div className="flex flex-col items-start gap-0.5">
                                                        <button
                                                            type="button"
                                                            onClick={(e) => { e.stopPropagation(); navigate(`/app/tutors?t=${tutorId}`, { state: { fromList: true } }) }}
                                                            className="text-left font-medium text-primary-700 underline decoration-primary-300 underline-offset-2 hover:text-primary-900"
                                                            title="Ver ficha del tutor"
                                                        >
                                                            {appointment.tutor_name || tutorLinkIndex.byId.get(tutorId)?.name || 'Tutor'}
                                                        </button>
                                                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-100 rounded px-1.5 py-0.5">Cliente registrado</span>
                                                    </div>
                                                )
                                            })()}
                                        </td>
                                        <td className="py-4 px-6">
                                            <div className="flex items-center gap-3">
                                                <div className="w-10 h-10 bg-silk-beige rounded-full flex items-center justify-center">
                                                    <User className="w-5 h-5 text-charcoal/50" />
                                                </div>
                                                <div>
                                                    {(() => {
                                                        const { petId } = resolveApptLinks(appointment)
                                                        return petId ? (
                                                            <button
                                                                type="button"
                                                                onClick={(e) => { e.stopPropagation(); navigate(`/app/patients/${petId}`) }}
                                                                className="font-medium text-primary-700 underline decoration-primary-300 underline-offset-2 hover:text-primary-900 text-left"
                                                                title="Ver ficha del paciente"
                                                            >
                                                                {appointment.patient_name || 'Paciente'}
                                                            </button>
                                                        ) : (
                                                            <p className="font-medium text-charcoal">{appointment.patient_name}</p>
                                                        )
                                                    })()}
                                                    <p className="text-sm text-charcoal/50 flex items-center gap-1">
                                                        <Phone className="w-3 h-3" />
                                                        {formatPhoneNumber(appointment.phone_number)}
                                                    </p>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="py-4 px-6">
                                            <p className="text-charcoal">{appointment.service}</p>
                                            {appointment.notes && (
                                                <p className="text-sm text-charcoal/50 mt-0.5">{appointment.notes}</p>
                                            )}
                                        </td>
                                        <td className="py-4 px-6 text-sm text-charcoal max-w-[200px] truncate" title={appointment.address || ''}>
                                            <div className="flex flex-col">
                                                <span className="truncate">{appointment.address || 'Linares Base'}</span>
                                                {appointment.address_references && (
                                                    <span className="text-[10px] text-charcoal/40 italic truncate">
                                                        Ref: {appointment.address_references}
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="py-4 px-6">
                                            <div className="flex items-center gap-2">
                                                <Calendar className="w-4 h-4 text-charcoal/40" />
                                                <div>
                                                    <p className="text-charcoal capitalize">{formatDate(appointment.appointment_date)}</p>
                                                    <p className="text-sm text-charcoal/50 flex items-center gap-1">
                                                        <Clock className="w-3 h-3" />
                                                        {formatTime(appointment.appointment_date)}
                                                    </p>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="py-4 px-6">
                                            <select
                                                value={appointment.status}
                                                onClick={(e) => e.stopPropagation()}
                                                onChange={(e) => {
                                                    const newStatus = e.target.value as 'pending' | 'confirmed' | 'cancelled' | 'completed'
                                                    if (newStatus !== appointment.status) updateAppointmentStatus(appointment.id, newStatus)
                                                }}
                                                title="Cambiar estado de la cita"
                                                className={cn(
                                                    'text-xs font-semibold rounded-full pl-2.5 pr-6 py-1 border-0 cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary-500/30',
                                                    getStatusColor(appointment.status)
                                                )}
                                            >
                                                <option value="pending">Pendiente</option>
                                                <option value="confirmed">Confirmada</option>
                                                <option value="completed">Completada</option>
                                                <option value="cancelled">Cancelada</option>
                                            </select>
                                        </td>
                                        <td className="py-4 pl-2 pr-6 text-left">
                                            <div className="flex items-center justify-start gap-2">
                                                {appointment.status === 'completed' && (
                                                    <button
                                                        onClick={() => handleSendSurvey(appointment)}
                                                        className="px-3 py-1.5 text-sm font-medium text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-soft transition-colors flex items-center gap-1"
                                                        title="Enviar Encuesta de Satisfacción"
                                                    >
                                                        <MessageCircle className="w-3 h-3" />
                                                        Encuesta
                                                    </button>
                                                )}
                                                <div className="relative" data-appointment-menu>
                                                    <button
                                                        type="button"
                                                        onClick={() => setOpenMenuId(openMenuId === appointment.id ? null : appointment.id)}
                                                        className="p-2 text-charcoal/50 hover:text-charcoal hover:bg-ivory rounded-soft transition-colors"
                                                    >
                                                        <MoreVertical className="w-4 h-4" />
                                                    </button>

                                                    {/* Dropdown Menu — controlado por clic, no por hover */}
                                                    {openMenuId === appointment.id && (
                                                        <div className={cn(
                                                            "absolute right-0 w-48 z-50",
                                                            (index >= filteredAppointments.length - 2) ? "bottom-full mb-1" : "top-full pt-1"
                                                        )}>
                                                            <div className="bg-white rounded-soft shadow-premium border border-silk-beige overflow-hidden">
                                                                <button
                                                                    onClick={() => {
                                                                        setOpenMenuId(null)
                                                                        setEditingId(appointment.id) // Set editing mode
                                                                        setNewAppointment({
                                                                            patient_name: appointment.patient_name,
                                                                            tutor_name: appointment.tutor_name || '',
                                                                            phone_number: appointment.phone_number,
                                                                            email: appointment.email || '',
                                                                            service: appointment.service,
                                                                            appointment_date: appointment.appointment_date.split('T')[0],
                                                                            appointment_time: (appointment.appointment_date.split('T')[1] ?? '00:00').slice(0, 5),
                                                                            notes: appointment.notes || '',
                                                                            professional_id: appointment.professional_id || '',
                                                                            address: appointment.address || '',
                                                                            address_references: appointment.address_references || '',
                                                                            tutor_id: resolveApptLinks(appointment).tutorId,
                                                                            pet_id: resolveApptLinks(appointment).petId
                                                                        })
                                                                        setShowModal(true) // Open modal
                                                                    }}
                                                                    className="w-full text-left px-4 py-2 text-sm text-charcoal hover:bg-ivory flex items-center gap-2"
                                                                >
                                                                    <Settings className="w-4 h-4" />
                                                                    Editar Cita
                                                                </button>
                                                                <button
                                                                    onClick={() => {
                                                                        setOpenMenuId(null)
                                                                        handleDeleteAppointment(appointment)
                                                                    }}
                                                                    className="w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-red-50 flex items-center gap-2"
                                                                >
                                                                    <Trash2 className="w-4 h-4" />
                                                                    Eliminar Cita
                                                                </button>
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>

                        {filteredAppointments.length === 0 && (
                            <div className="py-12 text-center">
                                <Calendar className="w-12 h-12 text-charcoal/20 mx-auto mb-4" />
                                <p className="text-charcoal/50">No se encontraron citas</p>
                            </div>
                        )}
                    </div>

                    {/* Appointments Cards (Mobile) */}
                    <div className="block md:hidden space-y-4">
                        {filteredAppointments.length > 0 ? filteredAppointments.map((appointment) => (
                            <div key={`mob-${appointment.id}`} className="bg-white rounded-2xl p-5 shadow-sm border border-silk-beige flex flex-col gap-4">
                                {/* Header: Patient & Status */}
                                <div className="flex justify-between items-start gap-3">
                                    <div className="flex items-center gap-3 min-w-0 flex-1">
                                        <div className="w-10 h-10 bg-silk-beige rounded-full flex items-center justify-center flex-shrink-0">
                                            <User className="w-5 h-5 text-charcoal/50" />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-col">
                                                {(() => {
                                                    const { tutorId, petId } = resolveApptLinks(appointment)
                                                    return (
                                                        <>
                                                            {tutorId ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => navigate(`/app/tutors?t=${tutorId}`, { state: { fromList: true } })}
                                                                    className="text-left text-[10px] font-bold text-primary-700 uppercase tracking-widest mb-0.5 underline decoration-primary-300 underline-offset-2"
                                                                >
                                                                    Tutor: {appointment.tutor_name || tutorLinkIndex.byId.get(tutorId)?.name || 'Ver ficha'} · Cliente registrado
                                                                </button>
                                                            ) : (
                                                                <p className="text-[10px] font-bold text-primary-600 uppercase tracking-widest mb-0.5">Tutor: {appointment.tutor_name || 'Desconocido'}</p>
                                                            )}
                                                            {petId ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => navigate(`/app/patients/${petId}`)}
                                                                    className="text-left font-bold text-primary-700 truncate text-sm sm:text-base leading-tight underline decoration-primary-300 underline-offset-2"
                                                                >
                                                                    {appointment.patient_name || 'Paciente'}
                                                                </button>
                                                            ) : (
                                                                <p className="font-bold text-charcoal truncate text-sm sm:text-base leading-tight">
                                                                    {appointment.patient_name}
                                                                </p>
                                                            )}
                                                        </>
                                                    )
                                                })()}
                                            </div>
                                            <div className="flex flex-col gap-1 mt-1">
                                                <p className="text-xs font-bold sm:text-xs text-charcoal/40 flex items-center gap-1">
                                                    <Phone className="w-3 h-3" />
                                                    {formatPhoneNumber(appointment.phone_number)}
                                                </p>
                                                <span className={cn('inline-flex items-center gap-1 text-[9px] px-2 py-0.5 rounded-full w-fit font-bold uppercase tracking-wider border mt-1', getStatusColor(appointment.status))}>
                                                    {getStatusIcon(appointment.status)}
                                                    {getStatusLabel(appointment.status)}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* Body: Service & Time */}
                                <div className="bg-ivory/80 rounded-xl p-3 flex flex-col gap-2.5">
                                    <div className="flex justify-between items-start gap-2">
                                        <span className="text-xs font-bold font-semibold text-charcoal/50 uppercase tracking-widest flex-shrink-0 mt-0.5">Dirección</span>
                                        <div className="text-right min-w-0">
                                            <p className="text-sm font-medium text-charcoal leading-tight truncate">{appointment.address || 'Linares Base'}</p>
                                            {appointment.address_references && (
                                                <p className="text-[10px] text-charcoal/40 italic mt-0.5 line-clamp-1">{appointment.address_references}</p>
                                            )}
                                        </div>
                                    </div>
                                    <div className="h-px w-full bg-silk-beige/50"></div>
                                    <div className="flex justify-between items-center gap-2">
                                        <span className="text-xs font-bold font-semibold text-charcoal/50 uppercase tracking-widest flex-shrink-0">Servicio</span>
                                        <span className="text-sm font-medium text-charcoal text-right truncate">{appointment.service}</span>
                                    </div>
                                    {appointment.notes && (
                                        <div className="p-2.5 bg-amber-50/50 border border-amber-100 rounded-xl">
                                            <p className="text-[10px] font-bold text-amber-700 uppercase tracking-wider mb-1 flex items-center gap-1">
                                                <AlertCircle className="w-3 h-3" />
                                                Motivo / Síntomas
                                            </p>
                                            <p className="text-xs text-charcoal/80 leading-relaxed italic">
                                                "{appointment.notes}"
                                            </p>
                                        </div>
                                    )}
                                    <div className="h-px w-full bg-silk-beige/50"></div>
                                    <div className="flex justify-between items-center gap-2">
                                        <span className="text-xs font-bold font-semibold text-charcoal/50 uppercase tracking-widest flex-shrink-0">Fecha / Hora</span>
                                        <div className="text-right">
                                            <span className="text-sm font-semibold text-charcoal block capitalize">{formatDate(appointment.appointment_date)}</span>
                                            <span className="text-xs text-charcoal/60 flex items-center justify-end gap-1 mt-0.5 font-medium">
                                                <div className="w-1.5 h-1.5 rounded-full bg-primary-500"></div>
                                                {formatTime(appointment.appointment_date)}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {/* Footer: Actions */}
                                <div className="flex gap-2 pt-1 border-t border-silk-beige/30 mt-1 pb-1">
                                    {appointment.status === 'pending' && (
                                        <>
                                            <button
                                                onClick={() => updateAppointmentStatus(appointment.id, 'confirmed')}
                                                className="flex-1 py-2 text-xs font-semibold text-emerald-600 bg-emerald-50 hover:bg-emerald-100 rounded-xl transition-colors"
                                            >
                                                Confirmar
                                            </button>
                                            <button
                                                onClick={() => updateAppointmentStatus(appointment.id, 'cancelled')}
                                                className="flex-1 py-2 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 rounded-xl transition-colors"
                                            >
                                                Cancelar
                                            </button>
                                        </>
                                    )}
                                    {appointment.status === 'confirmed' && (
                                        <button
                                            onClick={() => updateAppointmentStatus(appointment.id, 'completed')}
                                            className="flex-1 py-2 text-xs font-semibold text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-xl transition-colors"
                                        >
                                            Completar
                                        </button>
                                    )}
                                    {appointment.status === 'completed' && (
                                        <button
                                            onClick={() => handleSendSurvey(appointment)}
                                            className="flex-1 py-2 text-xs font-semibold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-xl transition-colors flex justify-center items-center gap-1.5"
                                        >
                                            <MessageCircle className="w-3.5 h-3.5" />
                                            Encuesta
                                        </button>
                                    )}

                                    {(appointment.status === 'confirmed' || appointment.status === 'pending') && (
                                        <button
                                            onClick={() => handleSendReminder(appointment)}
                                            className="p-2.5 text-green-600 hover:text-green-700 bg-green-50 hover:bg-green-100 rounded-xl transition-colors flex justify-center items-center"
                                            title="WhatsApp"
                                        >
                                            <MessageCircle className="w-4 h-4" />
                                        </button>
                                    )}

                                    <button
                                        onClick={() => {
                                            if (appointment.patient_name === 'Bloqueo de Agenda') {
                                                handleDeleteAppointment(appointment)
                                            } else {
                                                setEditingId(appointment.id)
                                                setNewAppointment({
                                                    patient_name: appointment.patient_name,
                                                    tutor_name: appointment.tutor_name || '',
                                                    phone_number: appointment.phone_number,
                                                    email: appointment.email || '',
                                                    service: appointment.service,
                                                    appointment_date: appointment.appointment_date.split('T')[0],
                                                    appointment_time: (appointment.appointment_date.split('T')[1] ?? '00:00').slice(0, 5),
                                                    notes: appointment.notes || '',
                                                    professional_id: appointment.professional_id || '',
                                                    address: appointment.address || '',
                                                    address_references: appointment.address_references || '',
                                                    tutor_id: resolveApptLinks(appointment).tutorId,
                                                    pet_id: resolveApptLinks(appointment).petId
                                                })
                                                setShowModal(true)
                                            }
                                        }}
                                        className="p-2.5 text-charcoal/60 hover:text-charcoal bg-ivory/50 hover:bg-silk-beige rounded-xl transition-colors flex justify-center items-center"
                                    >
                                        <Settings className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>
                        )) : (
                            <div className="py-12 flex flex-col items-center justify-center bg-white rounded-2xl border border-silk-beige text-charcoal/40 space-y-3">
                                <Calendar className="w-12 h-12 opacity-20" />
                                <p className="font-medium text-sm text-center">No hay citas en este rango temporal</p>
                            </div>
                        )}
                    </div>

                    {/* Google Calendar Events Section */}
                    {googleEvents.length > 0 && (
                        <div className="card-soft overflow-hidden mt-4">
                            <div className="flex items-center justify-between p-4 border-b border-silk-beige bg-blue-50/50">
                                <div className="flex items-center gap-2">
                                    <div className="w-3 h-3 rounded-full bg-blue-500" />
                                    <h3 className="font-medium text-charcoal text-sm">Google Calendar</h3>
                                    <span className="text-xs text-charcoal/50 bg-blue-100 px-2 py-0.5 rounded-full">
                                        {googleEvents.length} eventos
                                    </span>
                                </div>
                                <button
                                    onClick={fetchGoogleEvents}
                                    className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 transition-colors"
                                >
                                    <RefreshCw className={cn("w-3 h-3")} />
                                    Actualizar
                                </button>
                            </div>
                            <div className="divide-y divide-silk-beige/50">
                                {googleEvents
                                    .filter(event => {
                                        const eventDate = new Date(event.start)
                                        const now = new Date()
                                        now.setHours(0, 0, 0, 0)
                                        return eventDate >= now
                                    })
                                    .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime())
                                    .slice(0, 10)
                                    .map((event) => (
                                        <div
                                            key={event.id}
                                            className="flex items-center gap-4 p-4 hover:bg-ivory/50 transition-colors"
                                        >
                                            <div className="w-10 h-10 bg-blue-50 rounded-full flex items-center justify-center flex-shrink-0">
                                                <Calendar className="w-5 h-5 text-blue-500" />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <p className="font-medium text-charcoal truncate">{event.title}</p>
                                                {event.resource?.description && (
                                                    <p className="text-xs text-charcoal/50 truncate mt-0.5">{event.resource.description}</p>
                                                )}
                                            </div>
                                            <div className="text-right flex-shrink-0">
                                                <p className="text-sm text-charcoal capitalize">
                                                    {new Date(event.start).toLocaleDateString('es-MX', {
                                                        weekday: 'short',
                                                        day: 'numeric',
                                                        month: 'short',
                                                    })}
                                                </p>
                                                <p className="text-xs text-charcoal/50 flex items-center gap-1 justify-end">
                                                    <Clock className="w-3 h-3" />
                                                    {event.resource?.isAllDay ? 'Todo el día' : new Date(event.start).toLocaleTimeString('es-MX', {
                                                        hour: '2-digit',
                                                        minute: '2-digit',
                                                    })}
                                                </p>
                                            </div>
                                            {event.resource?.htmlLink && (
                                                <a
                                                    href={event.resource.htmlLink}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="p-2 text-blue-500 hover:text-blue-600 hover:bg-blue-50 rounded-soft transition-colors"
                                                    title="Abrir en Google Calendar"
                                                >
                                                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                                                        <polyline points="15 3 21 3 21 9" />
                                                        <line x1="10" y1="14" x2="21" y2="3" />
                                                    </svg>
                                                </a>
                                            )}
                                        </div>
                                    ))}
                            </div>
                        </div>
                    )}
                </>
            )
            }
            </>)}

            {/* New Appointment Modal */}
            {
                showModal && createPortal(
                    <div className="fixed inset-0 bg-charcoal/50 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
                        <div className="bg-white rounded-soft shadow-premium-lg w-full max-w-lg animate-scale-in max-h-[90vh] flex flex-col">
                            <div className="flex items-center justify-between p-6 border-b border-silk-beige flex-shrink-0">
                                <h2 className="text-xl font-bold text-charcoal">
                                    {editingId ? 'Editar Cita' : 'Nueva Cita'}
                                </h2>
                                <button
                                    onClick={() => {
                                        setShowModal(false)
                                        setEditingId(null)
                                        setNewAppointment(INITIAL_FORM_STATE)
                                    }}
                                    className="p-2 hover:bg-ivory rounded-soft transition-colors"
                                >
                                    <X className="w-5 h-5 text-charcoal/50" />
                                </button>
                            </div>

                            <div className="p-6 space-y-4 overflow-y-auto flex-1">
                                <div>
                                    <label className="block text-sm font-medium text-charcoal mb-2">
                                        Nombre del Tutor (Dueño) *
                                    </label>
                                    <div className="relative">
                                        <input
                                            type="text"
                                            value={newAppointment.tutor_name}
                                            onChange={(e) => handleTutorInputChange(e.target.value)}
                                            onFocus={() => {
                                                if (newAppointment.tutor_name && filteredTutors.length > 0) {
                                                    setShowTutorAutocomplete(true)
                                                }
                                            }}
                                            placeholder="Ej: Claudio González"
                                            className="input-soft w-full"
                                        />
                                        {showTutorAutocomplete && filteredTutors.length > 0 && (
                                            <div className="absolute top-full left-0 right-0 z-[110] mt-1 bg-white rounded-xl shadow-premium-lg border border-silk-beige overflow-hidden animate-scale-in">
                                                <div className="p-2 border-b border-silk-beige bg-ivory/30">
                                                    <p className="text-[10px] font-bold text-primary-600 uppercase tracking-widest">Tutores Encontrados</p>
                                                </div>
                                                {filteredTutors.map((tutor) => (
                                                    <button
                                                        key={tutor.id}
                                                        type="button"
                                                        onClick={() => handleTutorSelect(tutor)}
                                                        className="w-full text-left px-4 py-3 hover:bg-primary-50 flex flex-col transition-colors border-b border-silk-beige/30 last:border-0 group"
                                                    >
                                                        <span className="text-sm font-bold text-charcoal uppercase group-hover:text-primary-700">{tutor.name}</span>
                                                        <span className="text-[10px] text-charcoal/40 flex items-center gap-2 mt-0.5">
                                                            <div className="flex items-center gap-1">
                                                                <Phone className="w-2.5 h-2.5" /> {tutor.phone_number}
                                                            </div>
                                                            {tutor.address && (
                                                                <div className="flex items-center gap-1">
                                                                    <MapPin className="w-2.5 h-2.5" /> <span className="truncate max-w-[150px]">{tutor.address}</span>
                                                                </div>
                                                            )}
                                                        </span>
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                        {showTutorAutocomplete && (
                                            <div 
                                                className="fixed inset-0 z-[105]" 
                                                onClick={() => setShowTutorAutocomplete(false)}
                                            />
                                        )}
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-charcoal mb-2">
                                        Nombre del Paciente (Mascota)
                                    </label>
                                    <div className="relative">
                                        <input
                                            type="text"
                                            value={newAppointment.patient_name}
                                            onChange={(e) => handlePatientInputChange(e.target.value)}
                                            onFocus={() => {
                                                if (newAppointment.tutor_id && filteredPatients.length > 0) {
                                                    setShowPatientAutocomplete(true)
                                                }
                                            }}
                                            placeholder="Ej: Max"
                                            className="input-soft w-full"
                                        />
                                        {showPatientAutocomplete && filteredPatients.length > 0 && (
                                            <div className="absolute top-full left-0 right-0 z-[110] mt-1 bg-white rounded-xl shadow-premium-lg border border-silk-beige overflow-hidden animate-scale-in">
                                                <div className="p-2 border-b border-silk-beige bg-ivory/30">
                                                    <p className="text-[10px] font-bold text-primary-600 uppercase tracking-widest">Mascotas del Tutor</p>
                                                </div>
                                                {filteredPatients.map((patient) => (
                                                    <button
                                                        key={patient.id}
                                                        type="button"
                                                        onClick={() => handlePatientSelect(patient)}
                                                        className="w-full text-left px-4 py-3 hover:bg-primary-50 flex flex-col transition-colors border-b border-silk-beige/30 last:border-0 group"
                                                    >
                                                        <span className="text-sm font-bold text-charcoal uppercase group-hover:text-primary-700">{patient.name}</span>
                                                        <span className="text-[10px] text-charcoal/40 mt-0.5">
                                                            {patient.species || 'Especie no especificada'} {patient.breed ? `• ${patient.breed}` : ''}
                                                        </span>
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                        {showPatientAutocomplete && (
                                            <div 
                                                className="fixed inset-0 z-[105]" 
                                                onClick={() => setShowPatientAutocomplete(false)}
                                            />
                                        )}
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-charcoal mb-2">
                                        Teléfono *
                                    </label>
                                    <input
                                        type="tel"
                                        value={newAppointment.phone_number}
                                        onChange={(e) => setNewAppointment({ ...newAppointment, phone_number: e.target.value })}
                                        placeholder="Ej: 56912345678"
                                        className="input-soft w-full"
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-charcoal mb-2">
                                        Correo Electrónico
                                    </label>
                                    <div className="relative">
                                        <input
                                            type="email"
                                            value={newAppointment.email}
                                            onChange={(e) => setNewAppointment({ ...newAppointment, email: e.target.value })}
                                            placeholder="Ej: correo@ejemplo.com"
                                            className="input-soft w-full pl-10"
                                        />
                                        <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-charcoal/40" />
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-charcoal mb-2">
                                        Servicios *
                                        {selectedServices.length > 0 && (
                                            <span className="ml-2 text-xs font-normal text-charcoal/50">
                                                {selectedServices.length} seleccionado{selectedServices.length > 1 ? 's' : ''} · {selectedServices.reduce((sum, svcName) => {
                                                    const svcObj = services.find(s => s.name === svcName)
                                                    return sum + (svcObj ? svcObj.duration : 0)
                                                }, 0)} min total
                                            </span>
                                        )}
                                    </label>

                                    {/* Picker: dropdown + botón agregar */}
                                    <div className="flex gap-2 mb-2">
                                        <div className="relative flex-1">
                                            <select
                                                value={serviceDropdownVal}
                                                onChange={(e) => setServiceDropdownVal(e.target.value)}
                                                className="input-soft w-full appearance-none"
                                            >
                                                <option value="">Selecciona un servicio</option>
                                                {services
                                                    .filter(s => !selectedServices.includes(s.name))
                                                    .map((service) => (
                                                        <option key={service.id} value={service.name}>
                                                            {service.name} ({service.duration} min) - ${service.price}
                                                        </option>
                                                    ))}
                                            </select>
                                            <ChevronRight className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-charcoal/40 rotate-90 pointer-events-none" />
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (serviceDropdownVal && !selectedServices.includes(serviceDropdownVal)) {
                                                    setSelectedServices([...selectedServices, serviceDropdownVal])
                                                    setServiceDropdownVal('')
                                                }
                                            }}
                                            disabled={!serviceDropdownVal}
                                            className="px-4 py-2 bg-primary-600 text-white text-sm font-semibold rounded-lg disabled:opacity-40 disabled:cursor-not-allowed hover:bg-primary-700 transition-colors flex items-center gap-1.5 shrink-0"
                                        >
                                            <Plus className="w-3.5 h-3.5" />
                                            Agregar
                                        </button>
                                    </div>

                                    {/* Chips de servicios seleccionados */}
                                    {selectedServices.length > 0 && (
                                        <div className="flex flex-wrap gap-2 mt-1">
                                            {selectedServices.map((svcName) => {
                                                const svcObj = services.find(s => s.name === svcName)
                                                return (
                                                    <div
                                                        key={svcName}
                                                        className="flex items-center gap-1.5 bg-primary-50 border border-primary-200 text-primary-800 text-xs font-semibold px-2.5 py-1.5 rounded-lg"
                                                    >
                                                        <span>{svcName}</span>
                                                        {svcObj && (
                                                            <span className="text-primary-500 font-normal">
                                                                {svcObj.duration}min
                                                            </span>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={() => setSelectedServices(selectedServices.filter(s => s !== svcName))}
                                                            className="ml-0.5 text-primary-400 hover:text-primary-700 transition-colors"
                                                        >
                                                            <X className="w-3 h-3" />
                                                        </button>
                                                    </div>
                                                )
                                            })}
                                        </div>
                                    )}
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-charcoal mb-2">
                                        Profesional
                                    </label>
                                    <div className="relative">
                                        <select
                                            value={newAppointment.professional_id}
                                            onChange={(e) => {
                                                setNewAppointment({
                                                    ...newAppointment,
                                                    professional_id: e.target.value
                                                })
                                            }}
                                            className="input-soft w-full appearance-none"
                                        >
                                            <option value="">Sin asignar</option>
                                            {professionals.map((prof) => (
                                                <option key={prof.member_id} value={prof.member_id}>
                                                    {prof.first_name || ''} {prof.last_name || ''} {prof.job_title ? `(${prof.job_title})` : ''}
                                                </option>
                                            ))}
                                        </select>
                                        <ChevronRight className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-charcoal/40 rotate-90 pointer-events-none" />
                                    </div>
                                    {newAppointment.professional_id && (
                                        <div className="mt-1.5 flex items-center gap-2">
                                            {(() => {
                                                const prof = professionals.find(p => p.member_id === newAppointment.professional_id)
                                                return prof ? (
                                                    <>
                                                        <div className="w-3 h-3 rounded-full" style={{ backgroundColor: prof.color || '#8B5CF6' }} />
                                                        <span className="text-xs text-charcoal/60">
                                                            {prof.job_title || prof.specialty || prof.role}
                                                        </span>
                                                    </>
                                                ) : null
                                            })()}
                                        </div>
                                    )}
                                </div>

                                <div className="space-y-4">
                                    <div>
                                        <div className="flex items-center justify-between mb-2">
                                            <label className="block text-sm font-medium text-charcoal">
                                                Dirección
                                            </label>
                                            {newAppointment.address && (
                                                <a 
                                                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(newAppointment.address)}`}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="text-xs text-primary-600 hover:text-primary-700 font-medium flex items-center gap-1"
                                                >
                                                    <ExternalLink className="w-3 h-3" />
                                                    Ver en Maps
                                                </a>
                                            )}
                                        </div>
                                        <div className="relative">
                                            <input
                                                type="text"
                                                value={newAppointment.address || ''}
                                                onChange={(e) => setNewAppointment({ ...newAppointment, address: e.target.value })}
                                                placeholder="Ej: Calle 123, Talca"
                                                className="input-soft w-full pl-10"
                                            />
                                            <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-charcoal/40" />
                                        </div>
                                    </div>

                                    <div>
                                        <label className="block text-sm font-medium text-charcoal mb-2">
                                            Referencias de Ubicación
                                        </label>
                                        <input
                                            type="text"
                                            value={newAppointment.address_references || ''}
                                            onChange={(e) => setNewAppointment({ ...newAppointment, address_references: e.target.value })}
                                            placeholder="Ej: Portón verde, frente al parque"
                                            className="input-soft w-full"
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-sm font-medium text-charcoal mb-2">
                                            Fecha *
                                        </label>
                                        <input
                                            type="date"
                                            value={newAppointment.appointment_date}
                                            onChange={(e) => setNewAppointment({ ...newAppointment, appointment_date: e.target.value })}
                                            className="input-soft w-full !px-2 sm:!px-4"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-charcoal mb-2">
                                            Hora *
                                        </label>
                                        <div className="flex gap-2">
                                            <select
                                                className="input-soft w-full appearance-none text-center !px-1 sm:!px-4"
                                                value={(() => {
                                                    const [h] = newAppointment.appointment_time.split(':').map(Number)
                                                    if (h === 0) return 12
                                                    if (h > 12) return h - 12
                                                    return h || 12 // Default to 12 if empty/NaN? Actually value should be valid.
                                                })()}
                                                onChange={(e) => {
                                                    const [currentH, currentM] = newAppointment.appointment_time.split(':').map(Number)
                                                    // Determine current AM/PM
                                                    const isPM = currentH >= 12
                                                    let newH = parseInt(e.target.value)

                                                    if (isPM && newH !== 12) newH += 12
                                                    if (!isPM && newH === 12) newH = 0

                                                    setNewAppointment({
                                                        ...newAppointment,
                                                        appointment_time: `${newH.toString().padStart(2, '0')}:${currentM.toString().padStart(2, '0')}`
                                                    })
                                                }}
                                            >
                                                {Array.from({ length: 12 }, (_, i) => i + 1).map(h => (
                                                    <option key={h} value={h}>{h}</option>
                                                ))}
                                            </select>
                                            <select
                                                className="input-soft w-full appearance-none text-center !px-1 sm:!px-4"
                                                value={newAppointment.appointment_time.split(':')[1]}
                                                onChange={(e) => {
                                                    // eslint-disable-next-line @typescript-eslint/no-unused-vars
                                                    const [currentH, _] = newAppointment.appointment_time.split(':').map(Number)
                                                    // Handle NaN minutes if initialization failed

                                                    setNewAppointment({
                                                        ...newAppointment,
                                                        appointment_time: `${currentH.toString().padStart(2, '0')}:${e.target.value}`
                                                    })
                                                }}
                                            >
                                                {['00', '15', '30', '45'].map(m => (
                                                    <option key={m} value={m}>{m}</option>
                                                ))}
                                            </select>
                                            <select
                                                className="input-soft w-[65px] sm:w-[80px] appearance-none text-center bg-primary-50 font-medium text-primary-700 border-primary-200 !px-1 sm:!px-4"
                                                value={parseInt(newAppointment.appointment_time.split(':')[0]) >= 12 ? 'PM' : 'AM'}
                                                onChange={(e) => {
                                                    const [currentH, currentM] = newAppointment.appointment_time.split(':').map(Number)
                                                    const newIsPM = e.target.value === 'PM'
                                                    let newH = currentH

                                                    if (newIsPM && currentH < 12) newH += 12
                                                    if (!newIsPM && currentH >= 12) newH -= 12

                                                    setNewAppointment({
                                                        ...newAppointment,
                                                        appointment_time: `${newH.toString().padStart(2, '0')}:${currentM.toString().padStart(2, '0')}`
                                                    })
                                                }}
                                            >
                                                <option value="AM">AM</option>
                                                <option value="PM">PM</option>
                                            </select>
                                        </div>
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-charcoal mb-2">
                                        Motivo de la cita o notas (opcional)
                                    </label>
                                    <textarea
                                        value={newAppointment.notes}
                                        onChange={(e) => setNewAppointment({ ...newAppointment, notes: e.target.value })}
                                        placeholder="Ej: control anual, vacunación, cojera hace 2 días..."
                                        rows={3}
                                        className="input-soft w-full resize-none"
                                    />
                                </div>
                            </div>

                            <div className="flex flex-col gap-6 p-6 border-t border-silk-beige flex-shrink-0 bg-white rounded-b-soft overflow-hidden">
                                {editingId && (
                                    <div className="flex items-center justify-between border-b border-charcoal/5 pb-4">
                                        <button
                                            onClick={() => {
                                                const appt = appointments.find(a => a.id === editingId)
                                                if (appt && confirm('¿Estás SEGURO de que quieres ELIMINAR permanentemente esta cita del sistema?')) {
                                                    handleDeleteAppointment(appt)
                                                    setShowModal(false)
                                                }
                                            }}
                                            className="text-xs text-red-600 hover:text-red-700 font-bold flex items-center gap-1.5 px-3 py-1.5 bg-red-50 hover:bg-red-100 rounded-lg transition-all ring-1 ring-red-200"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                            Eliminar Cita
                                        </button>
                                        <button
                                            onClick={() => {
                                                if (confirm('¿Quieres marcar esta cita como CANCELADA (la cita se mantendrá en registros pero no en el calendario)?')) {
                                                    updateAppointmentStatus(editingId, 'cancelled')
                                                    setShowModal(false)
                                                }
                                            }}
                                            className="text-xs text-charcoal/50 hover:text-charcoal font-medium underline underline-offset-4 decoration-charcoal/20"
                                        >
                                            Sólo Cancelar
                                        </button>
                                    </div>
                                )}
                                
                                <div className="flex gap-3 w-full sm:justify-end">
                                    <button
                                        onClick={() => {
                                            setShowModal(false)
                                            setEditingId(null)
                                            setNewAppointment(INITIAL_FORM_STATE)
                                        }}
                                        className="btn-ghost flex-1 sm:flex-initial text-sm px-6"
                                    >
                                        Cerrar
                                    </button>
                                    <button
                                        onClick={handleSaveAppointment}
                                        disabled={saving || !newAppointment.tutor_name || !newAppointment.phone_number || !selectedServices.length || !newAppointment.appointment_date || !newAppointment.appointment_time}
                                        className="btn-primary flex-1 sm:px-8 flex items-center justify-center gap-2 text-sm whitespace-nowrap min-w-[160px]"
                                    >
                                        {saving ? (
                                            <><Loader2 className="w-4 h-4 animate-spin" /> Guardando...</>
                                        ) : (
                                            <><Plus className="w-4 h-4" /> {editingId ? 'Guardar Cambios' : 'Crear Cita'}</>
                                        )}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>,
                    document.body
                )
            }
            {/* Action Choice Modal */}
            {showActionChoiceModal && createPortal(
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-charcoal/60 backdrop-blur-sm animate-fade-in" onClick={() => setShowActionChoiceModal(false)} />
                    <div className="relative bg-white rounded-3xl shadow-premium-lg w-full max-w-sm overflow-hidden animate-scale-up border border-silk-beige">
                        <div className="p-6 text-center">
                            <div className="w-16 h-16 bg-primary-50 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-primary-100">
                                <CalendarIcon className="w-8 h-8 text-primary-600" />
                            </div>
                            <h3 className="text-xl font-black text-charcoal mb-2 uppercase tracking-tight">Gestión de Horario</h3>
                            <p className="text-charcoal/60 text-sm mb-6">
                                ¿Qué deseas hacer para el <br/>
                                <span className="font-bold text-charcoal">
                                    {selectedSlot && format(selectedSlot.start, "EEEE d 'de' MMMM, HH:mm 'hrs'", { locale: es })}
                                </span>?
                            </p>
                            
                            <div className="grid gap-3">
                                <button
                                    onClick={() => {
                                        if (selectedSlot) {
                                            setNewAppointment({
                                                ...INITIAL_FORM_STATE,
                                                appointment_date: format(selectedSlot.start, 'yyyy-MM-dd'),
                                                appointment_time: format(selectedSlot.start, 'HH:mm'),
                                            })
                                            setShowActionChoiceModal(false)
                                            setShowModal(true)
                                        }
                                    }}
                                    className="w-full py-4 bg-primary-600 text-white font-black rounded-2xl hover:bg-primary-700 transition-all flex items-center justify-center gap-3 shadow-lg shadow-primary-500/20 uppercase text-xs tracking-widest"
                                >
                                    <Plus className="w-5 h-5" />
                                    Nueva Cita Médica
                                </button>
                                
                                <button
                                    onClick={() => {
                                        if (!selectedSlot) return
                                        setShowActionChoiceModal(false)
                                        openBlockModal(selectedSlot.start)
                                    }}
                                    className="w-full py-4 bg-charcoal text-white font-black rounded-2xl hover:bg-black transition-all flex items-center justify-center gap-3 shadow-lg uppercase text-xs tracking-widest"
                                >
                                    <XCircle className="w-5 h-5" />
                                    Bloquear Horario
                                </button>
                                
                                <button
                                    onClick={() => setShowActionChoiceModal(false)}
                                    className="w-full py-3 text-charcoal/40 font-bold hover:text-charcoal transition-colors uppercase text-[10px] tracking-widest mt-2"
                                >
                                    Cancelar
                                </button>
                            </div>
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* Block Schedule Modal */}
            {showBlockModal && createPortal(
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-charcoal/60 backdrop-blur-sm animate-fade-in" onClick={() => !saving && setShowBlockModal(false)} />
                    <div className="relative bg-white rounded-3xl shadow-premium-lg w-full max-w-md overflow-hidden animate-scale-up border border-silk-beige">
                        <div className="flex items-center justify-between p-6 border-b border-silk-beige">
                            <div className="flex items-center gap-3">
                                <div className="w-11 h-11 bg-charcoal rounded-xl flex items-center justify-center">
                                    <XCircle className="w-5 h-5 text-white" />
                                </div>
                                <div>
                                    <h3 className="text-lg font-black text-charcoal uppercase tracking-tight">Bloquear Horario</h3>
                                    <p className="text-xs text-charcoal/50">Reserva un espacio en la agenda sin agendar una cita</p>
                                </div>
                            </div>
                            <button
                                onClick={() => setShowBlockModal(false)}
                                disabled={saving}
                                className="text-charcoal/40 hover:text-charcoal transition-colors disabled:opacity-40"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="p-6 space-y-4">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-sm font-semibold text-charcoal mb-1.5">Fecha *</label>
                                    <input
                                        type="date"
                                        value={blockForm.date}
                                        onChange={(e) => setBlockForm({ ...blockForm, date: e.target.value })}
                                        className="input-soft w-full [color-scheme:light]"
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-semibold text-charcoal mb-1.5">Hora *</label>
                                    <input
                                        type="time"
                                        value={blockForm.time}
                                        onChange={(e) => setBlockForm({ ...blockForm, time: e.target.value })}
                                        className="input-soft w-full [color-scheme:light]"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-sm font-semibold text-charcoal mb-1.5">Duración</label>
                                <div className="grid grid-cols-4 gap-2">
                                    {[30, 60, 120, 480].map((mins) => (
                                        <button
                                            key={mins}
                                            type="button"
                                            onClick={() => setBlockForm({ ...blockForm, duration: mins })}
                                            className={cn(
                                                'py-2.5 rounded-xl text-sm font-bold transition-colors border',
                                                blockForm.duration === mins
                                                    ? 'bg-charcoal text-white border-charcoal'
                                                    : 'bg-ivory text-charcoal/70 border-silk-beige hover:border-charcoal/30'
                                            )}
                                        >
                                            {mins === 480 ? 'Día' : mins >= 60 ? `${mins / 60} h` : `${mins} min`}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div>
                                <label className="block text-sm font-semibold text-charcoal mb-1.5">Motivo (opcional)</label>
                                <input
                                    type="text"
                                    value={blockForm.reason}
                                    onChange={(e) => setBlockForm({ ...blockForm, reason: e.target.value })}
                                    placeholder="Ej: Almuerzo, cirugía externa, capacitación"
                                    className="input-soft w-full"
                                />
                            </div>

                            {blockError && (
                                <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl px-4 py-3">
                                    {blockError}
                                </div>
                            )}
                        </div>

                        <div className="flex gap-3 p-6 border-t border-silk-beige bg-ivory/50">
                            <button
                                onClick={() => setShowBlockModal(false)}
                                disabled={saving}
                                className="px-5 py-3 rounded-xl font-bold text-charcoal/60 hover:text-charcoal transition-colors disabled:opacity-40"
                            >
                                Cancelar
                            </button>
                            <button
                                onClick={handleBlockSchedule}
                                disabled={saving || !blockForm.date || !blockForm.time}
                                className="flex-1 py-3 bg-charcoal text-white font-black rounded-xl hover:bg-black transition-all flex items-center justify-center gap-2 uppercase text-xs tracking-widest disabled:opacity-40"
                            >
                                {saving ? <><Loader2 className="w-4 h-4 animate-spin" /> Bloqueando...</> : <><XCircle className="w-4 h-4" /> Bloquear Horario</>}
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div >

        </>
    )
}
