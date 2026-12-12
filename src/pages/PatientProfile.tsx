import { useState, useEffect } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
    Dog,
    Syringe, ShieldAlert, FileText,
    Plus, Edit2, Trash2, Heart,
    Activity, ClipboardList, Save, X, Bell,
    Pill, Printer, MessageCircle, Mail, ArrowLeft,
    FileSignature, Link2, CheckCircle2, Scissors, RefreshCw
} from 'lucide-react'
import { toast } from 'react-hot-toast'
import { supabase, assertOk } from '@/lib/supabase'
import { Patient, Tutor, ClinicalRecord } from '@/types/database'
import { cn } from '@/lib/utils'

import { MedicalEventForm, MedicalHistoryEvent } from '@/components/patients/MedicalEventForm'
import { VaccineForm, VaccineEvent } from '@/components/patients/VaccineForm'
import { DewormingForm, DewormingEvent } from '@/components/patients/DewormingForm'
import { PrescriptionForm, Prescription } from '@/components/patients/PrescriptionForm'
import { ConsentForm } from '@/components/patients/ConsentForm'
import { GroomingProfileCard } from '@/components/grooming/GroomingProfileCard'
import { PatientFiles } from '@/components/patients/PatientFiles'
import { PetForm } from '@/components/patients/PetForm'
import { PatientReminders } from '@/components/patients/PatientReminders'

export default function PatientProfile() {
    const { id } = useParams<{ id: string }>()
    const navigate = useNavigate()
    const location = useLocation()
    const queryClient = useQueryClient()
    const [showEditPet, setShowEditPet] = useState(false)
    const [activeTab, setActiveTab] = useState<'history' | 'medical' | 'vaccines' | 'deworming' | 'prescriptions' | 'consents' | 'grooming' | 'files' | 'reminders'>('history')

    // ── Datos vía React Query — cacheados entre navegaciones (staleTime global 5 min).
    //    Volver a esta ficha (o abrir otra ya visitada) es instantáneo, sin spinner.
    //    Cada bloque es su propia query: el header aparece apenas resuelve el paciente,
    //    las pestañas se llenan a medida que llegan sin bloquear la página.
    const patientQuery = useQuery({
        queryKey: ['patient-profile', id],
        queryFn: async () => {
            const { data, error } = await supabase
                .from('patients')
                .select('*, tutors(*)')
                .eq('id', id as string)
                .single()
            if (error) throw error
            return data
        },
        enabled: !!id,
    })
    const patient = (patientQuery.data as Patient | undefined) ?? null
    const tutor = ((patientQuery.data as any)?.tutors as Tutor | null) ?? null
    const loading = patientQuery.isLoading

    /** Volver:
     *  1. Se abrió desde la ficha de un tutor → reabre esa ficha directo (la lista
     *     de tutores está cacheada, se abre al instante).
     *  2. Se llegó desde otra parte de la app (listado de Pacientes, etc.) →
     *     retrocede en el historial, vuelve exactamente a donde estaba.
     *  3. Link directo / recarga → cae al listado del tutor. */
    const goBack = () => {
        const fromTutorId = (location.state as { fromTutorId?: string } | null)?.fromTutorId
        // Se llegó desde la ficha del tutor (/app/tutors?t=<id>): retroceder en el
        // historial. Empujar una entrada nueva dejaba el botón "atrás" en bucle
        // (tutor → paciente → tutor → paciente…).
        if (fromTutorId || (location.key !== 'default' && window.history.length > 1)) {
            navigate(-1)
        } else if (tutor?.id) {
            navigate(`/app/tutors?t=${tutor.id}`, { replace: true })
        } else {
            navigate('/app/tutors')
        }
    }

    // Ficha inexistente / sin acceso → al listado de tutores (mismo comportamiento que antes).
    useEffect(() => {
        if (patientQuery.isError) {
            console.error('Error fetching pet profile:', patientQuery.error)
            navigate('/app/tutors')
        }
    }, [patientQuery.isError])

    const clinicalQuery = useQuery({
        queryKey: ['patient-clinical', id],
        queryFn: async () => {
            const { data } = await supabase
                .from('clinical_records')
                .select('*')
                .eq('patient_id', id as string)
                .maybeSingle()
            return (data as ClinicalRecord | null) ?? null
        },
        enabled: !!id,
    })
    const clinicalInfo = clinicalQuery.data ?? null

    const { data: historyEvents = [] } = useQuery<MedicalHistoryEvent[]>({
        queryKey: ['patient-history', id],
        queryFn: async () => {
            const { data, error } = await supabase
                .from('medical_history').select('*').eq('patient_id', id as string)
                .order('event_date', { ascending: false })
            if (error) throw error
            return (data as any) || []
        },
        enabled: !!id,
    })

    const { data: vaccines = [] } = useQuery<VaccineEvent[]>({
        queryKey: ['patient-vaccines', id],
        queryFn: async () => {
            const { data, error } = await supabase
                .from('vaccines').select('*').eq('patient_id', id as string)
                .order('application_date', { ascending: false })
            if (error) throw error
            return (data as any) || []
        },
        enabled: !!id,
    })

    const { data: dewormings = [] } = useQuery<DewormingEvent[]>({
        queryKey: ['patient-deworming', id],
        queryFn: async () => {
            const { data, error } = await supabase
                .from('deworming').select('*').eq('patient_id', id as string)
                .order('application_date', { ascending: false })
            if (error) throw error
            return (data as any) || []
        },
        enabled: !!id,
    })

    const { data: prescriptions = [] } = useQuery<Prescription[]>({
        queryKey: ['patient-prescriptions', id],
        queryFn: async () => {
            const { data, error } = await (supabase as any)
                .from('prescriptions').select('*').eq('patient_id', id as string)
                .order('issued_date', { ascending: false })
            if (error) throw error
            return (data as any) || []
        },
        enabled: !!id,
    })

    const { data: consents = [] } = useQuery<any[]>({
        queryKey: ['patient-consents', id],
        queryFn: async () => {
            const { data, error } = await (supabase as any)
                .from('consent_records')
                .select('id, template_title, template_key, status, required_signature_mode, acceptance_method, public_token, signed_at, signer_name, created_at')
                .eq('patient_id', id as string)
                .order('created_at', { ascending: false })
            if (error) throw error
            return (data as any) || []
        },
        enabled: !!id,
        // La firma ocurre en otra pestaña (/consentimiento/:token). Sin esto, al
        // volver el estado seguía "pendiente" hasta pasados los 5 min de staleTime.
        staleTime: 0,
        refetchOnWindowFocus: true,
    })

    // Refrescos tras alta/edición/borrado — invalidan la query correspondiente.
    // Mantienen la firma `fetchX()` para no tocar los ~10 puntos de llamada.
    const fetchTimeline = () => queryClient.invalidateQueries({ queryKey: ['patient-history', id] })
    const fetchVaccines = () => queryClient.invalidateQueries({ queryKey: ['patient-vaccines', id] })
    const fetchDewormings = () => queryClient.invalidateQueries({ queryKey: ['patient-deworming', id] })
    const fetchPrescriptions = () => queryClient.invalidateQueries({ queryKey: ['patient-prescriptions', id] })
    const fetchConsents = () => queryClient.invalidateQueries({ queryKey: ['patient-consents', id] })

    const { data: groomingSessions = [] } = useQuery<any[]>({
        queryKey: ['patient-grooming-sessions', id],
        queryFn: async () => {
            const { data, error } = await (supabase as any)
                .from('grooming_sessions').select('*').eq('patient_id', id as string)
                .order('session_date', { ascending: false })
            if (error) throw error
            return (data as any) || []
        },
        enabled: !!id,
    })
    const [sendingReport, setSendingReport] = useState<string | null>(null)
    const handleSendReport = async (sid: string, channel: 'whatsapp' | 'email') => {
        setSendingReport(`${sid}:${channel}`)
        try {
            const { data, error } = await supabase.functions.invoke('send-grooming-report', { body: { session_id: sid, channel } })
            if (error) throw error
            if (!(data as any)?.success) throw new Error((data as any)?.error || 'No se pudo enviar')
            toast.success(channel === 'whatsapp' ? 'Reporte enviado por WhatsApp' : 'Reporte enviado por correo')
        } catch (e: any) {
            toast.error(e?.message || 'No se pudo enviar')
        } finally {
            setSendingReport(null)
        }
    }

    // Records / forms UI state
    const [showEventForm, setShowEventForm] = useState(false)
    const [editingEvent, setEditingEvent] = useState<MedicalHistoryEvent | null>(null)
    const [showVaccineForm, setShowVaccineForm] = useState(false)
    const [editingVaccine, setEditingVaccine] = useState<VaccineEvent | null>(null)
    const [showDewormingForm, setShowDewormingForm] = useState(false)
    const [editingDeworming, setEditingDeworming] = useState<DewormingEvent | null>(null)
    const [showPrescriptionForm, setShowPrescriptionForm] = useState(false)
    const [sendingRx, setSendingRx] = useState<string | null>(null)
    const [showConsentForm, setShowConsentForm] = useState(false)
    const [sendingConsent, setSendingConsent] = useState<string | null>(null)

    // Clinical Info editing state
    const [isEditingClinical, setIsEditingClinical] = useState(false)
    const [clinicalFormData, setClinicalFormData] = useState({
        allergies: '',
        chronic_conditions: '',
        general_notes: ''
    })
    const [savingClinical, setSavingClinical] = useState(false)

    // Sincroniza el formulario de antecedentes cuando llegan (o cambian) los datos,
    // salvo que se esté editando en ese momento.
    useEffect(() => {
        if (clinicalInfo && !isEditingClinical) {
            setClinicalFormData({
                allergies: clinicalInfo.allergies || '',
                chronic_conditions: clinicalInfo.chronic_conditions || '',
                general_notes: clinicalInfo.general_notes || '',
            })
        }
    }, [clinicalInfo])

    const handleDeletePrescription = async (rxId: string) => {
        if (!confirm('¿Eliminar esta receta?')) return
        try {
            const { error } = await (supabase as any).from('prescriptions').delete().eq('id', rxId)
            if (error) throw error
            fetchPrescriptions()
        } catch (error: any) {
            console.error(error)
            toast.error('No se pudo eliminar la receta')
        }
    }

    const handleSendPrescription = async (rxId: string, channel: 'whatsapp' | 'email') => {
        setSendingRx(`${rxId}:${channel}`)
        try {
            const { data, error } = await supabase.functions.invoke('send-prescription', {
                body: { prescription_id: rxId, channel },
            })
            if (error) throw error
            if (!(data as any)?.success) throw new Error((data as any)?.error || 'No se pudo enviar la receta')
            toast.success(channel === 'whatsapp' ? 'Receta enviada por WhatsApp' : 'Receta enviada por correo')
        } catch (err: any) {
            toast.error(err?.message || 'No se pudo enviar la receta')
        } finally {
            setSendingRx(null)
        }
    }

    const handleDeleteConsent = async (cid: string) => {
        if (!confirm('¿Eliminar este consentimiento?')) return
        try {
            const { error } = await (supabase as any).from('consent_records').delete().eq('id', cid)
            if (error) throw error
            fetchConsents()
        } catch (e: any) {
            toast.error(e?.message || 'No se pudo eliminar el consentimiento')
        }
    }

    const handleSendConsent = async (cid: string, channel: 'whatsapp' | 'email') => {
        setSendingConsent(`${cid}:${channel}`)
        try {
            const { data, error } = await supabase.functions.invoke('send-consent', { body: { consent_id: cid, channel } })
            if (error) throw error
            if (!(data as any)?.success) throw new Error((data as any)?.error || 'No se pudo enviar')
            toast.success(channel === 'whatsapp' ? 'Enviado por WhatsApp' : 'Enviado por correo')
        } catch (e: any) {
            toast.error(e?.message || 'No se pudo enviar')
        } finally {
            setSendingConsent(null)
        }
    }

    const handleCopyConsentLink = (token: string) => {
        navigator.clipboard.writeText(`${window.location.origin}/consentimiento/${token}`)
        toast.success('Enlace copiado')
    }

    const handleDeleteVaccine = async (vid: string) => {
        if (!confirm('¿Eliminar registro de vacuna?')) return
        try {
            assertOk(await supabase.from('vaccines').delete().eq('id', vid))
            fetchVaccines()
        } catch (error) { console.error(error); alert('No se pudo eliminar la vacuna. Intenta de nuevo.') }
    }

    const handleDeleteDeworming = async (did: string) => {
        if (!confirm('¿Eliminar registro de desparasitación?')) return
        try {
            assertOk(await supabase.from('deworming').delete().eq('id', did))
            fetchDewormings()
        } catch (error) { console.error(error); alert('No se pudo eliminar la desparasitación. Intenta de nuevo.') }
    }

    const handleSaveClinicalInfo = async () => {
        if (!id) return
        setSavingClinical(true)
        try {
            if (clinicalInfo?.id) {
                const { error } = await (supabase.from('clinical_records') as any)
                    .update({
                        allergies: clinicalFormData.allergies,
                        chronic_conditions: clinicalFormData.chronic_conditions,
                        general_notes: clinicalFormData.general_notes,
                        updated_at: new Date().toISOString()
                    })
                    .eq('id', clinicalInfo.id)
                if (error) throw error
            } else {
                const { error } = await (supabase.from('clinical_records') as any)
                    .insert([{
                        patient_id: id,
                        clinic_id: patient?.clinic_id,
                        allergies: clinicalFormData.allergies,
                        chronic_conditions: clinicalFormData.chronic_conditions,
                        general_notes: clinicalFormData.general_notes
                    }])
                if (error) throw error
            }
            
            // Refresh
            const { data: newData } = await supabase
                .from('clinical_records')
                .select('*')
                .eq('patient_id', id)
                .maybeSingle()
            queryClient.setQueryData(['patient-clinical', id], (newData as ClinicalRecord | null) ?? null)
            setIsEditingClinical(false)
        } catch (error) {
            console.error('Error saving clinical info:', error)
            alert('Error al guardar antecedentes')
        } finally {
            setSavingClinical(false)
        }
    }

    const handleDeleteEvent = async (eventId: string) => {
        if (!confirm('¿Estás seguro de eliminar este registro histórico?')) return
        try {
            const { error } = await supabase.from('medical_history').delete().eq('id', eventId)
            if (error) throw error
            fetchTimeline()
        } catch (error) {
            console.error('Error deleting event:', error)
        }
    }

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center h-[60vh] gap-4">
                <div className="animate-spin w-10 h-10 border-4 border-primary-500 border-t-transparent rounded-full" />
                <p className="text-charcoal/50 font-medium tracking-tight">Cargando Ficha Médica...</p>
            </div>
        )
    }

    const formatSpecies = (species: string | null) => {
        const s = species?.toLowerCase() || ''
        if (s.includes('canin') || s.includes('perr') || s.includes('dog')) return 'CANINO'
        if (s.includes('felin') || s.includes('gat') || s.includes('michi')) return 'FELINO'
        return species?.toUpperCase() || '-'
    }

    const formatSex = (sex: string | null) => {
        const s = sex?.toUpperCase()
        if (s === 'M' || s === 'MN') return 'Macho'
        if (s === 'F' || s === 'FN' || s === 'H') return 'Hembra'
        return sex || '-'
    }

    if (!patient) return null

    return (
        <div className="space-y-6 animate-fade-in pb-20">
            {/* Header / Breadcrumbs */}
            <div className="flex flex-col gap-4">
                <button
                    onClick={goBack}
                    className="flex items-center gap-2 self-start text-xs font-black uppercase tracking-widest text-charcoal/60 hover:text-primary-600 bg-white border border-silk-beige hover:border-primary-200 px-3 py-2 rounded-full transition-colors"
                >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    {(location.state as { fromTutorId?: string } | null)?.fromTutorId && tutor?.name
                        ? `Volver a ${tutor.name}`
                        : 'Volver'}
                </button>
                <div className="hidden sm:flex items-center gap-2 text-xs font-bold font-bold text-charcoal/40 uppercase tracking-widest">
                    <button onClick={() => navigate('/app/tutors')} className="hover:text-primary-600 transition-colors">Tutores</button>
                    <span>/</span>
                    <button
                        onClick={() => navigate(tutor?.id ? `/app/tutors?t=${tutor.id}` : '/app/tutors')}
                        className="text-charcoal/60 hover:text-primary-600 transition-colors"
                    >
                        {tutor?.name}
                    </button>
                    <span>/</span>
                    <span className="text-primary-600 underline underline-offset-4">{patient.name}</span>
                </div>
                
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-5">
                        <div className="w-16 h-16 rounded-full bg-ivory flex items-center justify-center border-2 border-primary-100 shadow-soft ring-4 ring-white">
                            <Dog className="w-8 h-8 text-primary-600" />
                        </div>
                        <div>
                            <div className="flex items-center gap-3">
                                <h1 className="text-3xl font-black text-charcoal tracking-tighter uppercase">{patient.name}</h1>
                                <span className={cn(
                                    "px-2 py-0.5 rounded text-xs font-bold font-bold uppercase tracking-widest border",
                                    patient.status === 'alive' ? "bg-emerald-50 text-emerald-700 border-emerald-100" : "bg-charcoal text-white border-charcoal"
                                )}>
                                    {patient.status === 'alive' ? 'Vivo' : 'Difunto'}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setShowEditPet(true)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-silk-beige bg-white text-xs font-bold text-primary-700 hover:bg-primary-50"
                                    title="Editar datos del paciente"
                                >
                                    <Edit2 className="w-3.5 h-3.5" /> Editar
                                </button>
                            </div>
                            <p className="text-charcoal/50 font-bold text-xs uppercase tracking-widest mt-0.5">
                                {formatSpecies(patient.species)} • {patient.breed || 'Sin raza'} • {formatSex(patient.sex)}
                            </p>
                        </div>
                    </div>
                    
                    <div className="flex items-center gap-2">
                         <button
                            onClick={() => {
                                setEditingEvent(null)
                                setShowEventForm(true)
                            }}
                            className="btn-primary flex items-center gap-3 shadow-premium py-3 px-6"
                        >
                            <Plus className="w-4 h-4" />
                            Nueva Atención
                        </button>
                    </div>
                </div>
            </div>

            {/* Quick Summary Grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="card-soft p-5 bg-white border border-silk-beige shadow-sm">
                    <p className="text-xs font-bold font-bold text-charcoal/40 uppercase tracking-widest mb-2 leading-none">Edad Estimada</p>
                    <p className="text-xl font-black text-charcoal">
                        {(() => {
                            if (!patient.dob) return 'N/A'
                            const dob = new Date(patient.dob)
                            const now = new Date()
                            
                            let years = now.getFullYear() - dob.getFullYear()
                            let months = now.getMonth() - dob.getMonth()
                            let days = now.getDate() - dob.getDate()

                            if (days < 0) {
                                months -= 1
                            }
                            if (months < 0) {
                                years -= 1
                                months += 12
                            }

                            if (years > 0) {
                                return `${years} ${years === 1 ? 'año' : 'años'}${months > 0 ? ` y ${months} ${months === 1 ? 'mes' : 'meses'}` : ''}`
                            }
                            if (months > 0) {
                                return `${months} ${months === 1 ? 'mes' : 'meses'}`
                            }
                            return `${days > 0 ? days : 1} ${days === 1 ? 'día' : 'días'}`
                        })()}
                    </p>
                </div>
                <div className="card-soft p-5 bg-white border border-silk-beige shadow-sm">
                    <p className="text-xs font-bold font-bold text-charcoal/40 uppercase tracking-widest mb-2 leading-none">Último Peso</p>
                    <p className="text-xl font-black text-charcoal">{patient.weight ? `${patient.weight} kg` : 'N/A'}</p>
                </div>
                <div className="card-soft p-5 bg-white border border-silk-beige shadow-sm">
                    <p className="text-xs font-bold font-bold text-charcoal/40 uppercase tracking-widest mb-2 leading-none">Esterilizado</p>
                    <p className="text-xl font-black text-charcoal">{patient.is_sterilized ? 'SÍ' : 'NO'}</p>
                </div>
                <div className="card-soft p-5 bg-white border border-silk-beige shadow-sm">
                    <p className="text-xs font-bold font-bold text-charcoal/40 uppercase tracking-widest mb-2 leading-none">Tutor Resp.</p>
                    <p className="text-xl font-black text-charcoal truncate uppercase">{tutor?.name || '---'}</p>
                </div>
            </div>

            {/* Clinical Summary Panel */}
            {(historyEvents.length > 0 || vaccines.length > 0 || dewormings.length > 0) && (
                <div className="bg-white rounded-2xl border border-silk-beige shadow-soft-sm overflow-hidden">
                    <div className="bg-gradient-to-br from-primary-500 to-primary-700 px-6 py-4 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <Activity className="w-4 h-4 text-primary-200" />
                            <p className="text-sm font-black text-white uppercase tracking-widest">Resumen Clínico</p>
                        </div>
                        <p className="text-xs text-primary-200 font-bold">{historyEvents.length} {historyEvents.length === 1 ? 'atención' : 'atenciones'} registradas</p>
                    </div>
                    <div className="p-5">
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-4">
                            <div>
                                <p className="text-xs font-black text-charcoal/40 uppercase tracking-widest mb-1">Última Atención Médica</p>
                                {historyEvents[0] ? (
                                    <>
                                        <p className="text-sm font-bold text-charcoal">
                                            {new Date(historyEvents[0].event_date).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                                        </p>
                                        <p className="text-xs text-charcoal/40 mt-0.5">{historyEvents[0].event_type}</p>
                                    </>
                                ) : (
                                    <p className="text-sm font-bold text-charcoal/30">Sin consultas aún</p>
                                )}
                            </div>
                            <div>
                                <p className="text-xs font-black text-charcoal/40 uppercase tracking-widest mb-1">Próxima Vacuna</p>
                                {vaccines[0]?.next_dose_date ? (
                                    <>
                                        <p className={cn("text-sm font-bold",
                                            new Date(vaccines[0].next_dose_date) < new Date() ? 'text-red-500' :
                                            new Date(vaccines[0].next_dose_date) < new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) ? 'text-amber-500' :
                                            'text-emerald-600'
                                        )}>
                                            {new Date(vaccines[0].next_dose_date).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                                        </p>
                                        <p className="text-xs text-charcoal/40 mt-0.5">{vaccines[0].name}</p>
                                    </>
                                ) : (
                                    <p className="text-sm font-bold text-charcoal/30">Sin registro</p>
                                )}
                            </div>
                            <div>
                                <p className="text-xs font-black text-charcoal/40 uppercase tracking-widest mb-2">Última Desparasitación</p>
                                <div className="space-y-1.5">
                                    {(['Interno', 'Externo'] as const).map(tipo => {
                                        const last = dewormings.find(d => d.type === tipo)
                                        return (
                                            <div key={tipo} className="flex items-center gap-2">
                                                <span className="text-[10px] font-black text-charcoal/30 uppercase w-12 shrink-0">{tipo}</span>
                                                {last ? (
                                                    <span className="text-xs font-bold text-charcoal">
                                                        {new Date(last.application_date).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                                                    </span>
                                                ) : (
                                                    <span className="text-xs font-bold text-charcoal/30">—</span>
                                                )}
                                            </div>
                                        )
                                    })}
                                </div>
                            </div>
                            <div>
                                <p className="text-xs font-black text-charcoal/40 uppercase tracking-widest mb-2">Últimas Atenciones</p>
                                <div className="space-y-1.5">
                                    {[
                                        ...historyEvents.map(e => ({ date: e.event_date, label: e.event_type || 'Atención', kind: 'history' })),
                                        ...vaccines.map(v => ({ date: v.application_date, label: v.name, kind: 'vaccine' })),
                                        ...dewormings.map(d => ({ date: d.application_date, label: `Desparás. ${d.type}`, kind: 'deworming' }))
                                    ]
                                        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                                        .slice(0, 3)
                                        .map((item, i) => (
                                            <div key={i} className="flex items-center gap-2">
                                                <div className={cn(
                                                    "w-1.5 h-1.5 rounded-full shrink-0",
                                                    item.kind === 'vaccine' ? 'bg-emerald-500' :
                                                    item.kind === 'deworming' ? 'bg-amber-500' : 'bg-primary-500'
                                                )} />
                                                <span className="text-xs text-charcoal/60 truncate">{item.label}</span>
                                                <span className="text-[10px] text-charcoal/30 shrink-0 ml-auto">
                                                    {new Date(item.date).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}
                                                </span>
                                            </div>
                                        ))
                                    }
                                    {historyEvents.length === 0 && vaccines.length === 0 && dewormings.length === 0 && (
                                        <p className="text-xs font-bold text-charcoal/30">Sin registros</p>
                                    )}
                                </div>
                            </div>
                        </div>
                        {(historyEvents[0]?.diagnosis || historyEvents[0]?.procedure_notes) && (
                            <div className="mt-4 p-3 bg-primary-50 rounded-xl border border-primary-100">
                                <p className="text-xs font-black text-primary-700 uppercase tracking-widest mb-1">Última nota clínica</p>
                                <p className="text-xs text-charcoal/60 leading-relaxed line-clamp-2">
                                    {historyEvents[0].diagnosis || historyEvents[0].procedure_notes}
                                </p>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Main Content Tabs */}
            <div className="flex flex-col gap-6 ">
                <div className="flex items-center gap-1 border-b border-silk-beige overflow-x-auto no-scrollbar bg-white rounded-t-soft h-16">
                    <button
                        onClick={() => setActiveTab('history')}
                        className={cn(
                            "px-8 h-full text-xs font-bold uppercase tracking-widest transition-all relative border-r border-silk-beige whitespace-nowrap",
                            activeTab === 'history' ? "text-primary-700 bg-primary-50/30" : "text-charcoal/40 hover:text-charcoal/60 hover:bg-ivory"
                        )}
                    >
                        <div className="flex items-center gap-3">
                            <ClipboardList className="w-4 h-4" />
                            <span>Atenciones</span>
                        </div>
                        {activeTab === 'history' && <div className="absolute bottom-0 left-0 right-0 h-1 bg-primary-600" />}
                    </button>
                    <button
                        onClick={() => setActiveTab('medical')}
                        className={cn(
                            "px-8 h-full text-xs font-bold uppercase tracking-widest transition-all relative border-r border-silk-beige whitespace-nowrap",
                            activeTab === 'medical' ? "text-primary-700 bg-primary-50/30" : "text-charcoal/40 hover:text-charcoal/60 hover:bg-ivory"
                        )}
                    >
                        <div className="flex items-center gap-3">
                            <Activity className="w-4 h-4" />
                            <span>Antecedentes</span>
                        </div>
                        {activeTab === 'medical' && <div className="absolute bottom-0 left-0 right-0 h-1 bg-primary-600" />}
                    </button>
                    <button
                        onClick={() => setActiveTab('vaccines')}
                        className={cn(
                            "px-8 h-full text-xs font-bold uppercase tracking-widest transition-all relative border-r border-silk-beige whitespace-nowrap",
                            activeTab === 'vaccines' ? "text-primary-700 bg-primary-50/30" : "text-charcoal/40 hover:text-charcoal/60 hover:bg-ivory"
                        )}
                    >
                        <div className="flex items-center gap-3">
                            <Syringe className="w-4 h-4" />
                            <span>Vacunas</span>
                        </div>
                        {activeTab === 'vaccines' && <div className="absolute bottom-0 left-0 right-0 h-1 bg-primary-600" />}
                    </button>
                    <button
                        onClick={() => setActiveTab('deworming')}
                        className={cn(
                            "px-8 h-full text-xs font-bold uppercase tracking-widest transition-all relative whitespace-nowrap",
                            activeTab === 'deworming' ? "text-primary-700 bg-primary-50/30" : "text-charcoal/40 hover:text-charcoal/60 hover:bg-ivory"
                        )}
                    >
                        <div className="flex items-center gap-3">
                            <ShieldAlert className="w-4 h-4" />
                            <span>Parasitología</span>
                        </div>
                        {activeTab === 'deworming' && <div className="absolute bottom-0 left-0 right-0 h-1 bg-primary-600" />}
                    </button>
                    <button
                        onClick={() => setActiveTab('prescriptions')}
                        className={cn(
                            "px-8 h-full text-xs font-bold uppercase tracking-widest transition-all relative border-l border-silk-beige whitespace-nowrap",
                            activeTab === 'prescriptions' ? "text-primary-700 bg-primary-50/30" : "text-charcoal/40 hover:text-charcoal/60 hover:bg-ivory"
                        )}
                    >
                        <div className="flex items-center gap-3">
                            <Pill className="w-4 h-4" />
                            <span>Recetas</span>
                        </div>
                        {activeTab === 'prescriptions' && <div className="absolute bottom-0 left-0 right-0 h-1 bg-primary-600" />}
                    </button>
                    <button
                        onClick={() => setActiveTab('consents')}
                        className={cn(
                            "px-8 h-full text-xs font-bold uppercase tracking-widest transition-all relative border-l border-silk-beige whitespace-nowrap",
                            activeTab === 'consents' ? "text-primary-700 bg-primary-50/30" : "text-charcoal/40 hover:text-charcoal/60 hover:bg-ivory"
                        )}
                    >
                        <div className="flex items-center gap-3">
                            <FileSignature className="w-4 h-4" />
                            <span>Consentimientos</span>
                        </div>
                        {activeTab === 'consents' && <div className="absolute bottom-0 left-0 right-0 h-1 bg-primary-600" />}
                    </button>
                    <button
                        onClick={() => setActiveTab('grooming')}
                        className={cn(
                            "px-8 h-full text-xs font-bold uppercase tracking-widest transition-all relative border-l border-silk-beige whitespace-nowrap",
                            activeTab === 'grooming' ? "text-primary-700 bg-primary-50/30" : "text-charcoal/40 hover:text-charcoal/60 hover:bg-ivory"
                        )}
                    >
                        <div className="flex items-center gap-3">
                            <Scissors className="w-4 h-4" />
                            <span>Estética</span>
                        </div>
                        {activeTab === 'grooming' && <div className="absolute bottom-0 left-0 right-0 h-1 bg-primary-600" />}
                    </button>
                    <button
                        onClick={() => setActiveTab('files')}
                        className={cn(
                            "px-8 h-full text-xs font-bold uppercase tracking-widest transition-all relative border-r border-silk-beige whitespace-nowrap",
                            activeTab === 'files' ? "text-primary-700 bg-primary-50/30" : "text-charcoal/40 hover:text-charcoal/60 hover:bg-ivory"
                        )}
                    >
                        <div className="flex items-center gap-3">
                            <FileText className="w-4 h-4" />
                            <span>Archivos</span>
                        </div>
                        {activeTab === 'files' && <div className="absolute bottom-0 left-0 right-0 h-1 bg-primary-600" />}
                    </button>
                    <button
                        onClick={() => setActiveTab('reminders')}
                        className={cn(
                            "px-8 h-full text-xs font-bold uppercase tracking-widest transition-all relative whitespace-nowrap",
                            activeTab === 'reminders' ? "text-primary-700 bg-primary-50/30" : "text-charcoal/40 hover:text-charcoal/60 hover:bg-ivory"
                        )}
                    >
                        <div className="flex items-center gap-3">
                            <Bell className="w-4 h-4" />
                            <span>Recordatorios</span>
                        </div>
                        {activeTab === 'reminders' && <div className="absolute bottom-0 left-0 right-0 h-1 bg-primary-600" />}
                    </button>
                </div>

                <div className="min-h-[500px] animate-slide-up">
                    {activeTab === 'history' && (
                        <div className="space-y-6">
                            {historyEvents.length === 0 ? (
                                <div className="text-center py-24 bg-white rounded-soft border border-dashed border-silk-beige shadow-sm">
                                    <FileText className="w-16 h-16 text-charcoal/10 mx-auto mb-4" />
                                    <h3 className="text-charcoal font-black uppercase tracking-tighter text-xl">Historia en Blanco</h3>
                                    <p className="text-charcoal/40 text-sm mt-1 font-medium max-w-sm mx-auto">Comienza registrando la primera atención médica para crear la línea de tiempo de {patient.name}</p>
                                    <button
                                        onClick={() => setShowEventForm(true)}
                                        className="btn-primary mt-8 py-3 px-8 shadow-premium"
                                    >
                                        Registrar Primera Atención
                                    </button>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-6 relative before:absolute before:left-8 before:top-4 before:bottom-4 before:w-0.5 before:bg-silk-beige/60">
                                    {historyEvents.map(event => (
                                        <div key={event.id} className="relative pl-20 group">
                                            {/* dot */}
                                            <div className="absolute left-6 top-6 w-5 h-5 rounded-full bg-white border-4 border-primary-500 shadow-sm z-10 transition-transform group-hover:scale-125" />
                                            
                                            <div className="bg-white p-6 rounded-soft border border-silk-beige shadow-sm hover:shadow-soft-md transition-all group-hover:border-primary-200">
                                                <div className="flex justify-between items-start mb-5 pb-4 border-b border-silk-beige">
                                                    <div className="flex items-center gap-4">
                                                        <div className="flex flex-col">
                                                            <p className="text-xs font-bold font-bold text-charcoal/30 uppercase tracking-widest leading-none mb-1">
                                                                {new Date(event.event_date).toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' })}
                                                            </p>
                                                            <h4 className="text-xl font-black text-charcoal uppercase tracking-tighter">{event.event_type}</h4>
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                                        <button onClick={() => {
                                                            setEditingEvent(event)
                                                            setShowEventForm(true)
                                                        }} className="p-2.5 hover:bg-silk-beige text-charcoal/40 hover:text-charcoal rounded-soft">
                                                            <Edit2 className="w-4 h-4" />
                                                        </button>
                                                        <button onClick={() => handleDeleteEvent(event.id)} className="p-2.5 hover:bg-red-50 text-charcoal/40 hover:text-red-500 rounded-soft">
                                                            <Trash2 className="w-4 h-4" />
                                                        </button>
                                                    </div>
                                                </div>
                                                <div className="space-y-5">
                                                    <div>
                                                         <p className="text-xs font-bold font-bold text-primary-600 uppercase tracking-widest mb-2 leading-none">Diagnóstico / Motivo</p>
                                                         <p className="text-lg font-bold text-charcoal leading-snug">{event.diagnosis || 'Pendiente'}</p>
                                                    </div>
                                                    
                                                    {event.physical_exam?.findings && (
                                                        <div className="bg-primary-50/40 p-5 rounded-soft border border-primary-100">
                                                            <p className="text-xs font-bold text-primary-600 uppercase tracking-widest mb-2 leading-none">Hallazgos del Examen Físico</p>
                                                            <p className="text-charcoal/80 leading-relaxed whitespace-pre-wrap text-sm font-medium">{event.physical_exam.findings}</p>
                                                        </div>
                                                    )}

                                                    {event.procedure_notes && (
                                                        <div className="bg-ivory/80 p-5 rounded-soft border border-silk-beige/50">
                                                            <p className="text-xs font-bold font-bold text-charcoal/40 uppercase tracking-widest mb-2 leading-none">Notas de Evolución</p>
                                                            <p className="text-charcoal/80 leading-relaxed whitespace-pre-wrap text-sm font-medium">{event.procedure_notes}</p>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                    
                    {activeTab === 'medical' && (
                        <div className="bg-white p-10 rounded-soft border border-silk-beige shadow-sm animate-fade-in relative">
                            {/* Toggle Edit Mode */}
                            {!isEditingClinical ? (
                                <button 
                                    onClick={() => setIsEditingClinical(true)}
                                    className="absolute top-6 right-6 p-2.5 bg-ivory hover:bg-silk-beige text-charcoal/60 rounded-soft border border-silk-beige transition-all flex items-center gap-2 text-xs font-bold uppercase tracking-widest"
                                >
                                    <Edit2 className="w-3.5 h-3.5" />
                                    Editar Antecedentes
                                </button>
                            ) : (
                                <div className="absolute top-6 right-6 flex items-center gap-2">
                                    <button 
                                        onClick={() => setIsEditingClinical(false)}
                                        className="p-2.5 bg-white hover:bg-red-50 text-red-600 rounded-soft border border-red-100 transition-all flex items-center gap-2 text-xs font-bold uppercase tracking-widest"
                                        disabled={savingClinical}
                                    >
                                        <X className="w-3.5 h-3.5" />
                                        Cancelar
                                    </button>
                                    <button 
                                        onClick={handleSaveClinicalInfo}
                                        className="p-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-soft shadow-premium transition-all flex items-center gap-2 text-xs font-bold uppercase tracking-widest"
                                        disabled={savingClinical}
                                    >
                                        {savingClinical ? <Activity className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                                        Guardar Cambios
                                    </button>
                                </div>
                            )}

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-16 pt-8">
                                <section className="space-y-8">
                                    <h3 className="text-lg font-black text-charcoal flex items-center gap-3 uppercase tracking-tighter">
                                        <Heart className="w-5 h-5 text-red-500" />
                                        Perfil de Riesgo
                                    </h3>
                                    <div className="space-y-6">
                                        <div className="group relative">
                                            <p className="text-xs font-bold font-bold text-charcoal/30 uppercase tracking-widest mb-2 pl-4 border-l-2 border-red-500">Alergias Conocidas</p>
                                            {isEditingClinical ? (
                                                <input 
                                                    type="text"
                                                    value={clinicalFormData.allergies}
                                                    onChange={(e) => setClinicalFormData({...clinicalFormData, allergies: e.target.value})}
                                                    className="input-soft bg-red-50/10 border-red-100 focus:ring-red-200"
                                                    placeholder="Ej: Penicilina, Pollo, Abejas..."
                                                />
                                            ) : (
                                                <div className="p-5 bg-red-50/30 rounded-soft border border-red-100">
                                                    <p className="text-red-700 font-bold text-sm uppercase">{clinicalInfo?.allergies || 'Sin alergias registradas'}</p>
                                                </div>
                                            )}
                                        </div>
                                        <div className="group relative">
                                            <p className="text-xs font-bold font-bold text-charcoal/30 uppercase tracking-widest mb-2 pl-4 border-l-2 border-amber-500">Enfermedades Crónicas</p>
                                            {isEditingClinical ? (
                                                <input 
                                                    type="text"
                                                    value={clinicalFormData.chronic_conditions}
                                                    onChange={(e) => setClinicalFormData({...clinicalFormData, chronic_conditions: e.target.value})}
                                                    className="input-soft bg-amber-50/10 border-amber-100 focus:ring-amber-200"
                                                    placeholder="Ej: Diabetes, Insuficiencia Renal..."
                                                />
                                            ) : (
                                                <div className="p-5 bg-amber-50/30 rounded-soft border border-amber-100">
                                                    <p className="text-amber-800 font-bold text-sm uppercase">{clinicalInfo?.chronic_conditions || 'Ninguna registrada'}</p>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </section>
                                <section className="space-y-8">
                                    <h3 className="text-lg font-black text-charcoal flex items-center gap-3 uppercase tracking-tighter">
                                        <ClipboardList className="w-5 h-5 text-primary-500" />
                                        Notas Permanentes
                                    </h3>
                                    <div className={cn(
                                        "p-6 bg-ivory rounded-soft border border-silk-beige min-h-[250px] relative group transition-colors",
                                        isEditingClinical && "ring-2 ring-primary-200 border-primary-300"
                                    )}>
                                        {isEditingClinical ? (
                                            <textarea 
                                                value={clinicalFormData.general_notes}
                                                onChange={(e) => setClinicalFormData({...clinicalFormData, general_notes: e.target.value})}
                                                className="w-full h-full bg-transparent border-none focus:ring-0 text-sm text-charcoal font-medium resize-none p-0"
                                                placeholder="Comportamiento, cirugías previas, advertencias..."
                                                rows={8}
                                            />
                                        ) : (
                                            <p className="text-sm text-charcoal/60 leading-relaxed font-medium whitespace-pre-wrap">
                                                {clinicalInfo?.general_notes || 'Utiliza este espacio para notas de comportamiento, cirugías previas importantes o de gran relevancia para el manejo del paciente...'}
                                            </p>
                                        )}
                                    </div>
                                </section>
                            </div>
                        </div>
                    )}
                    
                    {activeTab === 'vaccines' && (
                        <div className="space-y-6 animate-fade-in">
                            <div className="flex justify-between items-center bg-white p-4 rounded-soft border border-silk-beige shadow-sm">
                                <div>
                                    <h3 className="font-bold text-charcoal uppercase tracking-tighter">Registro de Vacunación</h3>
                                    <p className="text-xs text-charcoal/50">Historial de inmunizaciones del paciente</p>
                                </div>
                                <button onClick={() => setShowVaccineForm(true)} className="btn-primary py-2 px-4 flex items-center gap-2 text-sm shadow-premium">
                                    <Plus className="w-4 h-4" /> Agregar Vacuna
                                </button>
                            </div>

                            {vaccines.length === 0 ? (
                                <div className="text-center py-16 bg-white rounded-soft border border-dashed border-silk-beige shadow-sm">
                                    <Syringe className="w-12 h-12 text-primary-200 mx-auto mb-3" />
                                    <h3 className="text-charcoal font-black uppercase tracking-tighter text-lg">Sin Registros</h3>
                                    <p className="text-charcoal/40 text-sm mt-1 max-w-sm mx-auto font-medium">Aún no se han registrado vacunas para este paciente.</p>
                                </div>
                            ) : (
                                <div className="grid gap-4">
                                    {vaccines.map(v => (
                                        <div key={v.id} className="bg-white p-5 rounded-soft border border-silk-beige flex justify-between items-center group shadow-sm transition-all hover:border-primary-200 hover:shadow-soft-md">
                                            <div className="flex items-center gap-4">
                                                <div className="w-10 h-10 rounded-full bg-primary-50 flex items-center justify-center">
                                                    <Syringe className="w-5 h-5 text-primary-500" />
                                                </div>
                                                <div>
                                                    <h4 className="font-bold text-charcoal">{v.name}</h4>
                                                    <p className="text-xs text-charcoal/60 mt-1">
                                                        Aplicada: <span className="font-bold text-charcoal">{new Date(v.application_date).toLocaleDateString('es-ES', { timeZone: 'UTC' })}</span>
                                                        {v.next_dose_date && (
                                                            <> • Próxima: <span className="font-bold text-primary-600">{new Date(v.next_dose_date).toLocaleDateString('es-ES', { timeZone: 'UTC' })}</span></>
                                                        )}
                                                    </p>
                                                    {v.notes && <p className="text-xs text-charcoal/40 mt-1.5">{v.notes}</p>}
                                                </div>
                                            </div>
                                            <div className="flex opacity-0 group-hover:opacity-100 transition-opacity">
                                                <button onClick={() => { setEditingVaccine(v); setShowVaccineForm(true); }} className="p-2.5 text-charcoal/40 hover:text-charcoal hover:bg-silk-beige rounded-soft"><Edit2 className="w-4 h-4" /></button>
                                                <button onClick={() => handleDeleteVaccine(v.id)} className="p-2.5 text-charcoal/40 hover:text-red-500 hover:bg-red-50 rounded-soft ml-1"><Trash2 className="w-4 h-4" /></button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {activeTab === 'deworming' && (
                        <div className="space-y-6 animate-fade-in">
                            <div className="flex justify-between items-center bg-white p-4 rounded-soft border border-silk-beige shadow-sm">
                                <div>
                                    <h3 className="font-bold text-charcoal uppercase tracking-tighter">Control Antiparasitario</h3>
                                    <p className="text-xs text-charcoal/50">Historial interno y externo</p>
                                </div>
                                <button onClick={() => setShowDewormingForm(true)} className="btn-primary py-2 px-4 flex items-center gap-2 text-sm shadow-premium bg-amber-600 hover:bg-amber-700">
                                    <Plus className="w-4 h-4" /> Registrar 
                                </button>
                            </div>

                            {dewormings.length === 0 ? (
                                <div className="text-center py-16 bg-white rounded-soft border border-dashed border-silk-beige shadow-sm">
                                    <ShieldAlert className="w-12 h-12 text-amber-200 mx-auto mb-3" />
                                    <h3 className="text-charcoal font-black uppercase tracking-tighter text-lg">Sin Registros</h3>
                                    <p className="text-charcoal/40 text-sm mt-1 max-w-sm mx-auto font-medium">Aún no se han registrado desparasitaciones para este paciente.</p>
                                </div>
                            ) : (
                                <div className="grid gap-4">
                                    {dewormings.map(d => (
                                        <div key={d.id} className="bg-white p-5 rounded-soft border border-silk-beige flex justify-between items-center group shadow-sm transition-all hover:border-amber-200 hover:shadow-soft-md">
                                            <div className="flex items-center gap-4">
                                                <div className="w-10 h-10 rounded-full bg-amber-50 flex items-center justify-center">
                                                    <ShieldAlert className="w-5 h-5 text-amber-600" />
                                                </div>
                                                <div>
                                                    <div className="flex items-center gap-2">
                                                        <h4 className="font-bold text-charcoal">{d.brand || 'Desparasitación'}</h4>
                                                        <span className="px-2 py-0.5 rounded-full text-[12px] font-bold bg-amber-100 text-amber-700 uppercase">
                                                            {d.type}
                                                        </span>
                                                        {d.weight && <span className="text-xs font-bold text-charcoal/40 ml-2">{d.weight} kg</span>}
                                                    </div>
                                                    <p className="text-xs text-charcoal/60 mt-1.5">
                                                        Aplicada: <span className="font-bold text-charcoal">{new Date(d.application_date).toLocaleDateString('es-ES', { timeZone: 'UTC' })}</span>
                                                        {d.next_dose_date && (
                                                            <> • Próxima: <span className="font-bold text-amber-600">{new Date(d.next_dose_date).toLocaleDateString('es-ES', { timeZone: 'UTC' })}</span></>
                                                        )}
                                                    </p>
                                                    {d.notes && <p className="text-xs text-charcoal/40 mt-1.5">{d.notes}</p>}
                                                </div>
                                            </div>
                                            <div className="flex opacity-0 group-hover:opacity-100 transition-opacity">
                                                <button onClick={() => { setEditingDeworming(d); setShowDewormingForm(true); }} className="p-2.5 text-charcoal/40 hover:text-charcoal hover:bg-silk-beige rounded-soft"><Edit2 className="w-4 h-4" /></button>
                                                <button onClick={() => handleDeleteDeworming(d.id)} className="p-2.5 text-charcoal/40 hover:text-red-500 hover:bg-red-50 rounded-soft ml-1"><Trash2 className="w-4 h-4" /></button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {activeTab === 'prescriptions' && (
                        <div className="space-y-6 animate-fade-in">
                            <div className="flex justify-between items-center bg-white p-4 rounded-soft border border-silk-beige shadow-sm">
                                <div>
                                    <h3 className="font-bold text-charcoal uppercase tracking-tighter">Recetas Médicas</h3>
                                    <p className="text-xs text-charcoal/50">Descargables en PDF y enviables al tutor</p>
                                </div>
                                <button onClick={() => setShowPrescriptionForm(true)} className="btn-primary py-2 px-4 flex items-center gap-2 text-sm shadow-premium">
                                    <Plus className="w-4 h-4" /> Nueva Receta
                                </button>
                            </div>

                            {prescriptions.length === 0 ? (
                                <div className="text-center py-16 bg-white rounded-soft border border-dashed border-silk-beige shadow-sm">
                                    <Pill className="w-12 h-12 text-primary-200 mx-auto mb-3" />
                                    <h3 className="text-charcoal font-black uppercase tracking-tighter text-lg">Sin Recetas</h3>
                                    <p className="text-charcoal/40 text-sm mt-1 max-w-sm mx-auto font-medium">Aún no se ha emitido ninguna receta para este paciente.</p>
                                </div>
                            ) : (
                                <div className="grid gap-4">
                                    {prescriptions.map((rx: any) => {
                                        const itemCount = Array.isArray(rx.items) ? rx.items.length : 0
                                        const docLabel = rx.document_type === 'orden' ? 'Orden médica'
                                            : rx.document_type === 'derivacion' ? 'Derivación' : 'Receta'
                                        return (
                                            <div key={rx.id} className="bg-white p-5 rounded-soft border border-silk-beige shadow-sm transition-all hover:border-primary-200 hover:shadow-soft-md">
                                                <div className="flex justify-between items-start gap-4">
                                                    <div className="flex items-start gap-4 min-w-0">
                                                        <div className="w-10 h-10 rounded-full bg-primary-50 flex items-center justify-center shrink-0">
                                                            <Pill className="w-5 h-5 text-primary-500" />
                                                        </div>
                                                        <div className="min-w-0">
                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                <h4 className="font-bold text-charcoal">
                                                                    {new Date(rx.issued_date + 'T12:00:00').toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' })}
                                                                </h4>
                                                                {rx.document_type && rx.document_type !== 'receta' && (
                                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-700 uppercase tracking-wide">{docLabel}</span>
                                                                )}
                                                            </div>
                                                            <p className="text-xs text-charcoal/60 mt-1">
                                                                {itemCount > 0
                                                                    ? `${itemCount} ${itemCount === 1 ? 'medicamento' : 'medicamentos'}`
                                                                    : 'Sin medicamentos'}
                                                                {rx.prescriber_name ? ` · ${rx.prescriber_name}` : ''}
                                                            </p>
                                                            {rx.diagnosis && <p className="text-xs text-charcoal/40 mt-1 line-clamp-1">{rx.diagnosis}</p>}
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-silk-beige">
                                                    <button
                                                        onClick={() => window.open(`/receta/${rx.public_token}?print=1`, '_blank', 'noopener')}
                                                        className="text-xs font-bold uppercase tracking-widest text-charcoal/60 hover:text-primary-600 flex items-center gap-1.5 px-2.5 py-1.5 rounded hover:bg-primary-50"
                                                    >
                                                        <Printer className="w-3.5 h-3.5" /> Ver / Imprimir
                                                    </button>
                                                    <button
                                                        onClick={() => handleSendPrescription(rx.id, 'whatsapp')}
                                                        disabled={sendingRx === `${rx.id}:whatsapp`}
                                                        className="text-xs font-bold uppercase tracking-widest text-charcoal/60 hover:text-emerald-600 flex items-center gap-1.5 px-2.5 py-1.5 rounded hover:bg-emerald-50 disabled:opacity-40"
                                                    >
                                                        <MessageCircle className="w-3.5 h-3.5" /> {sendingRx === `${rx.id}:whatsapp` ? 'Enviando...' : 'WhatsApp'}
                                                    </button>
                                                    <button
                                                        onClick={() => handleSendPrescription(rx.id, 'email')}
                                                        disabled={sendingRx === `${rx.id}:email` || !tutor?.email}
                                                        title={tutor?.email ? '' : 'El tutor no tiene correo registrado'}
                                                        className="text-xs font-bold uppercase tracking-widest text-charcoal/60 hover:text-primary-600 flex items-center gap-1.5 px-2.5 py-1.5 rounded hover:bg-primary-50 disabled:opacity-40"
                                                    >
                                                        <Mail className="w-3.5 h-3.5" /> {sendingRx === `${rx.id}:email` ? 'Enviando...' : 'Correo'}
                                                    </button>
                                                    <button
                                                        onClick={() => handleDeletePrescription(rx.id)}
                                                        className="text-xs font-bold uppercase tracking-widest text-charcoal/40 hover:text-red-500 flex items-center gap-1.5 px-2.5 py-1.5 rounded hover:bg-red-50 ml-auto"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" /> Eliminar
                                                    </button>
                                                </div>
                                            </div>
                                        )
                                    })}
                                </div>
                            )}
                        </div>
                    )}

                    {activeTab === 'consents' && (
                        <div className="space-y-6 animate-fade-in">
                            <div className="flex justify-between items-center bg-white p-4 rounded-soft border border-silk-beige shadow-sm">
                                <div>
                                    <h3 className="font-bold text-charcoal uppercase tracking-tighter">Consentimientos</h3>
                                    <p className="text-xs text-charcoal/50">Firmables por enlace — sin imprimir</p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <button onClick={() => fetchConsents()} title="Actualizar"
                                        className="p-2 rounded-soft text-charcoal/40 hover:text-primary-600 hover:bg-primary-50">
                                        <RefreshCw className="w-4 h-4" />
                                    </button>
                                    <button onClick={() => setShowConsentForm(true)} className="btn-primary py-2 px-4 flex items-center gap-2 text-sm shadow-premium">
                                        <Plus className="w-4 h-4" /> Emitir
                                    </button>
                                </div>
                            </div>

                            {consents.length === 0 ? (
                                <div className="text-center py-16 bg-white rounded-soft border border-dashed border-silk-beige shadow-sm">
                                    <FileSignature className="w-12 h-12 text-primary-200 mx-auto mb-3" />
                                    <h3 className="text-charcoal font-black uppercase tracking-tighter text-lg">Sin consentimientos</h3>
                                    <p className="text-charcoal/40 text-sm mt-1 max-w-sm mx-auto font-medium">Emite un consentimiento y envíalo al tutor para que lo firme desde su teléfono.</p>
                                </div>
                            ) : (
                                <div className="grid gap-4">
                                    {consents.map((c: any) => {
                                        const badge = c.status === 'signed'
                                            ? { text: 'Firmado', cls: 'bg-emerald-100 text-emerald-700' }
                                            : c.status === 'declined'
                                                ? { text: 'Rechazado', cls: 'bg-red-100 text-red-700' }
                                                : { text: 'Pendiente', cls: 'bg-amber-100 text-amber-700' }
                                        return (
                                            <div key={c.id} className="bg-white p-5 rounded-soft border border-silk-beige shadow-sm transition-all hover:border-primary-200 hover:shadow-soft-md">
                                                <div className="flex items-start gap-4">
                                                    <div className="w-10 h-10 rounded-full bg-primary-50 flex items-center justify-center shrink-0">
                                                        {c.status === 'signed' ? <CheckCircle2 className="w-5 h-5 text-emerald-500" /> : <FileSignature className="w-5 h-5 text-primary-500" />}
                                                    </div>
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <h4 className="font-bold text-charcoal">{c.template_title}</h4>
                                                            <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide", badge.cls)}>{badge.text}</span>
                                                        </div>
                                                        <p className="text-xs text-charcoal/60 mt-1">
                                                            {new Date(c.created_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' })}
                                                            {c.status === 'signed' && c.signer_name ? ` · Firmado por ${c.signer_name}` : ''}
                                                        </p>
                                                    </div>
                                                </div>
                                                <div className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-silk-beige">
                                                    <button onClick={() => window.open(`/consentimiento/${c.public_token}${c.status === 'signed' ? '?print=1' : ''}`, '_blank', 'noopener')}
                                                        className="text-xs font-bold uppercase tracking-widest text-charcoal/60 hover:text-primary-600 flex items-center gap-1.5 px-2.5 py-1.5 rounded hover:bg-primary-50">
                                                        {c.status === 'signed' ? <><Printer className="w-3.5 h-3.5" /> Ver / Imprimir</> : <><FileSignature className="w-3.5 h-3.5" /> Abrir</>}
                                                    </button>
                                                    {c.status !== 'signed' && (
                                                        <>
                                                            <button onClick={() => handleSendConsent(c.id, 'whatsapp')} disabled={sendingConsent === `${c.id}:whatsapp`}
                                                                className="text-xs font-bold uppercase tracking-widest text-charcoal/60 hover:text-emerald-600 flex items-center gap-1.5 px-2.5 py-1.5 rounded hover:bg-emerald-50 disabled:opacity-40">
                                                                <MessageCircle className="w-3.5 h-3.5" /> {sendingConsent === `${c.id}:whatsapp` ? 'Enviando...' : 'WhatsApp'}
                                                            </button>
                                                            <button onClick={() => handleSendConsent(c.id, 'email')} disabled={sendingConsent === `${c.id}:email` || !tutor?.email}
                                                                title={tutor?.email ? '' : 'El tutor no tiene correo registrado'}
                                                                className="text-xs font-bold uppercase tracking-widest text-charcoal/60 hover:text-primary-600 flex items-center gap-1.5 px-2.5 py-1.5 rounded hover:bg-primary-50 disabled:opacity-40">
                                                                <Mail className="w-3.5 h-3.5" /> {sendingConsent === `${c.id}:email` ? 'Enviando...' : 'Correo'}
                                                            </button>
                                                            <button onClick={() => handleCopyConsentLink(c.public_token)}
                                                                className="text-xs font-bold uppercase tracking-widest text-charcoal/60 hover:text-primary-600 flex items-center gap-1.5 px-2.5 py-1.5 rounded hover:bg-primary-50">
                                                                <Link2 className="w-3.5 h-3.5" /> Copiar enlace
                                                            </button>
                                                        </>
                                                    )}
                                                    <button onClick={() => handleDeleteConsent(c.id)}
                                                        className="text-xs font-bold uppercase tracking-widest text-charcoal/40 hover:text-red-500 flex items-center gap-1.5 px-2.5 py-1.5 rounded hover:bg-red-50 ml-auto">
                                                        <Trash2 className="w-3.5 h-3.5" /> Eliminar
                                                    </button>
                                                </div>
                                            </div>
                                        )
                                    })}
                                </div>
                            )}
                        </div>
                    )}

                    {activeTab === 'grooming' && (
                        <div className="space-y-6 animate-fade-in">
                            <GroomingProfileCard
                                patientId={id!}
                                clinicId={(patient as any)?.clinic_id || ''}
                                patientBreed={patient?.breed}
                                patientWeight={(patient as any)?.weight}
                            />
                            <div className="bg-white p-4 rounded-soft border border-silk-beige shadow-sm">
                                <h3 className="font-bold text-charcoal uppercase tracking-tighter mb-3">Historial de sesiones</h3>
                                {groomingSessions.length === 0 ? (
                                    <p className="text-sm text-charcoal/40 italic">Sin sesiones de estética registradas.</p>
                                ) : (
                                    <div className="space-y-3">
                                        {groomingSessions.map((s: any) => {
                                            const svcCount = Array.isArray(s.services) ? s.services.length : 0
                                            const closed = svcCount > 0 || (s.after_photos?.length ?? 0) > 0
                                            return (
                                                <div key={s.id} className="border border-silk-beige rounded-soft p-4">
                                                    <div className="flex items-start justify-between gap-3">
                                                        <div className="min-w-0">
                                                            <p className="font-bold text-charcoal text-sm">
                                                                {new Date(s.session_date + 'T12:00:00').toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' })}
                                                            </p>
                                                            <p className="text-xs text-charcoal/60 mt-0.5">
                                                                {svcCount > 0 ? s.services.map((x: any) => x.name).join(', ') : (closed ? '' : 'En proceso')}
                                                            </p>
                                                            {s.findings && <p className="text-xs text-charcoal/50 mt-1 line-clamp-2">{s.findings}</p>}
                                                            {s.next_visit_date && <p className="text-[11px] text-emerald-700 mt-1">Próxima visita: {new Date(s.next_visit_date + 'T12:00:00').toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</p>}
                                                        </div>
                                                        <div className="flex gap-1 shrink-0">
                                                            {(s.before_photos || []).slice(0, 1).map((u: string, i: number) => <img key={i} src={u} alt="" className="w-12 h-12 rounded object-cover border border-silk-beige" />)}
                                                            {(s.after_photos || []).slice(0, 1).map((u: string, i: number) => <img key={i} src={u} alt="" className="w-12 h-12 rounded object-cover border border-silk-beige" />)}
                                                        </div>
                                                    </div>
                                                    {closed && (
                                                        <div className="flex flex-wrap gap-2 mt-3 pt-3 border-t border-silk-beige">
                                                            <button onClick={() => window.open(`/estetica/${s.public_token}?print=1`, '_blank', 'noopener')}
                                                                className="text-xs font-bold uppercase tracking-widest text-charcoal/60 hover:text-primary-600 flex items-center gap-1.5 px-2.5 py-1.5 rounded hover:bg-primary-50">
                                                                <Printer className="w-3.5 h-3.5" /> Ver reporte
                                                            </button>
                                                            <button onClick={() => handleSendReport(s.id, 'whatsapp')} disabled={sendingReport === `${s.id}:whatsapp`}
                                                                className="text-xs font-bold uppercase tracking-widest text-charcoal/60 hover:text-emerald-600 flex items-center gap-1.5 px-2.5 py-1.5 rounded hover:bg-emerald-50 disabled:opacity-40">
                                                                <MessageCircle className="w-3.5 h-3.5" /> {sendingReport === `${s.id}:whatsapp` ? 'Enviando...' : 'WhatsApp'}
                                                            </button>
                                                            <button onClick={() => handleSendReport(s.id, 'email')} disabled={sendingReport === `${s.id}:email` || !tutor?.email}
                                                                title={tutor?.email ? '' : 'El tutor no tiene correo registrado'}
                                                                className="text-xs font-bold uppercase tracking-widest text-charcoal/60 hover:text-primary-600 flex items-center gap-1.5 px-2.5 py-1.5 rounded hover:bg-primary-50 disabled:opacity-40">
                                                                <Mail className="w-3.5 h-3.5" /> {sendingReport === `${s.id}:email` ? 'Enviando...' : 'Correo'}
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            )
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {activeTab === 'files' && (
                        <div className="space-y-6 animate-fade-in">
                            <PatientFiles patientId={id!} />
                        </div>
                    )}

                    {activeTab === 'reminders' && (
                        <div className="space-y-6 animate-fade-in">
                            <PatientReminders patientId={id!} />
                        </div>
                    )}
                </div>
            </div>

            {showEventForm && (
                <MedicalEventForm
                    patientId={patient.id}
                    event={editingEvent}
                    onClose={() => {
                        setShowEventForm(false)
                        setEditingEvent(null)
                    }}
                    onSave={() => {
                        fetchTimeline()
                    }}
                />
            )}

            {showVaccineForm && (
                <VaccineForm
                    patient={patient}
                    event={editingVaccine}
                    onClose={() => {
                        setShowVaccineForm(false)
                        setEditingVaccine(null)
                    }}
                    onSave={() => {
                        fetchVaccines()
                    }}
                />
            )}

            {showDewormingForm && (
                <DewormingForm
                    patient={patient}
                    event={editingDeworming}
                    onClose={() => {
                        setShowDewormingForm(false)
                        setEditingDeworming(null)
                    }}
                    onSave={() => {
                        fetchDewormings()
                    }}
                />
            )}

            {showPrescriptionForm && (
                <PrescriptionForm
                    patient={patient}
                    tutorName={tutor?.name}
                    onClose={() => setShowPrescriptionForm(false)}
                    onSave={() => fetchPrescriptions()}
                />
            )}

            {showConsentForm && (
                <ConsentForm
                    patient={patient}
                    tutor={tutor}
                    onClose={() => setShowConsentForm(false)}
                    onSave={() => fetchConsents()}
                />
            )}

            {showEditPet && (
                <PetForm
                    tutorId={(patient as any).tutor_id || tutor?.id || ''}
                    clinicId={(patient as any).clinic_id}
                    pet={patient}
                    onClose={() => setShowEditPet(false)}
                    onSave={() => {
                        queryClient.invalidateQueries({ queryKey: ['patient-profile', id] })
                        queryClient.invalidateQueries({ queryKey: ['patients-with-tutor'] })
                        queryClient.invalidateQueries({ queryKey: ['tutor-pets'] })
                        toast.success('Datos del paciente actualizados')
                    }}
                />
            )}
        </div>
    )
}
