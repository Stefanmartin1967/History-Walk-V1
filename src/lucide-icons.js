/**
 * lucide-icons.js
 * Source unique pour les icônes Lucide — cherry-pick des icônes réellement utilisées.
 * Permet le tree-shaking et réduit le bundle (~200-400KB).
 *
 * Pour ajouter une icône : importer ici et l'ajouter à appIcons.
 */

import {
    createIcons,

    // Navigation & actions
    ArrowLeft, ArrowLeftToLine, ArrowUp, ArrowDown, ArrowDown01, ArrowDown10, ArrowUp01, ArrowUp10,
    ArrowRight, ChevronDown, ChevronLeft, ChevronRight, ChevronUp,
    RotateCcw, RotateCw, RefreshCw, Repeat, LocateFixed, Locate, Home,

    // Interface
    X, XCircle, Check, CheckCircle, CheckCircle2, Circle,
    Plus, PlusCircle, Minus, Move, MoveVertical, Maximize, Maximize2, Minimize, Minimize2, ZoomIn, ZoomOut, Link,
    Eye, EyeOff, Lock, LogIn, LogOut,
    Settings, LayoutDashboard, LayoutGrid, List, ListChecks, ListTodo,
    Search, Filter, ListFilter,

    // Fichiers & données
    File, FilePlus, FileDown, FileText, FileEdit, FolderDown, FolderOpen,
    Download, DownloadCloud, Upload, UploadCloud, CloudUpload,
    Database, HardDrive, Save, Copy, Send, Trash, Trash2,
    Archive, // carte Maintenance du CC (admin-maintenance)
    GitMerge, // fusion d'un candidat Scout dans le lieu qu'il double (poi-duplicate.js)

    // Carte & circuit
    Map, MapPin, MapPinOff, MapPinPlus, NotebookPen, Route, Split, Globe, Compass, Navigation, Navigation2,
    Waypoints, // points de passage (routing in-app niveau 2)
    Layers,    // calque de référence (routing in-app PR3)
    Settings2, Monitor, // comparateur d'itinéraire : « Ajuster », moteur BRouter de ce PC

    // Médias
    Camera, Image, ImageOff, ImagePlus, ImageDown, ImageUp,
    Mic, MicOff, Volume2, Play,

    // Sécurité & statut
    ShieldAlert, ShieldCheck, ShieldOff, ShieldX,
    AlertTriangle, AlertCircle, Info, Bug, Key, KeyRound,
    Loader2, LoaderCircle, Hourglass, CircleDot,

    // Communication
    Mail, Github, Facebook, QrCode, ScanLine, ScanEye, Smartphone, WifiOff, CloudOff,

    // Badges & gamification
    Award, Trophy, Star, StarOff, Rocket, Sparkles, Zap, Crown,
    Bird, Flame, Snowflake, PawPrint, Mountain, Dog, Sprout, Feather, Footprints,

    // Catégories POI (map.js iconMap)
    CircleHelp, Hotel, CarTaxiFront,
    Car, // « Itinéraire » vers le départ d'un circuit (suivi, écran du circuit)

    // Suivi GPS mobile (wake lock chip ; le son hors du tracé coupé)
    Sun, VolumeX,

    // UI & layout
    Pencil, Edit3, Printer, Palette, Languages, Paperclip, BookOpen,
    Clock, Calendar, CalendarCheck, CalendarOff, CalendarArrowUp, CalendarArrowDown,
    CalendarClock, Phone, Bookmark, Landmark, Building, Wrench, DoorOpen,
    Ticket, Table, Package, PackageCheck, Server, ServerCog,
    Luggage, Heart, Coffee, Utensils, Ruler,

    // Sidebar V2 (refonte Mes Circuits — PR B)
    SlidersHorizontal, MoreVertical, BadgeCheck, Scale,

    // Point d'accès au tracé v2 (chantier drapeaux 31/05/2026)
    Flag,

    // Onglet Circuit V2 (refonte avril 2026 — consultation + création)
    Crosshair, GripVertical, Eraser, ExternalLink, Share2, Share, SquarePlus, BookmarkX,

    // Catégorisation au batch (modale import photo, 01/06/2026)
    Tags,

    // Rognage photo (modale import, 03/06/2026)
    Crop,
    // Floutage photo (modale import, 09/11/2026) ; Tracer / Déplacer du zoom
    Grid2x2, SquareDashed, Hand,

    // Photos de travail gardées après import (25/09/2026)
    Pin, PinOff,

} from 'lucide';

export { createIcons };

// « Bloqué » (suivi, 28/12/2026) : le chemin de « route » qui s'arrête sur une
// croix. Lucide n'a pas ce dessin ; l'idée est de Stefan, le tracé est à nous.
const RouteBlocked = [
    ['circle', { cx: '6', cy: '5', r: '3' }],
    ['path', { d: 'M9 5h8.5a3.5 3.5 0 0 1 0 7h-11a3.5 3.5 0 0 0 0 7H12' }],
    ['path', { d: 'm16 16 6 6', class: 'ico-block-x' }],
    ['path', { d: 'm22 16-6 6', class: 'ico-block-x' }],
];

export const appIcons = {
    RouteBlocked,
    ArrowLeft, ArrowLeftToLine, ArrowUp, ArrowDown, ArrowDown01, ArrowDown10, ArrowUp01, ArrowUp10,
    ArrowRight, ChevronDown, ChevronLeft, ChevronRight, ChevronUp,
    RotateCcw, RotateCw, RefreshCw, Repeat, LocateFixed, Locate, Home,

    X, XCircle, Check, CheckCircle, CheckCircle2, Circle,
    Plus, PlusCircle, Minus, Move, MoveVertical, Maximize, Maximize2, Minimize, Minimize2, ZoomIn, ZoomOut, Link,
    Eye, EyeOff, Lock, LogIn, LogOut,
    Settings, LayoutDashboard, LayoutGrid, List, ListChecks, ListTodo,
    Search, Filter, ListFilter,

    File, FilePlus, FileDown, FileText, FileEdit, FolderDown, FolderOpen,
    Download, DownloadCloud, Upload, UploadCloud, CloudUpload,
    Database, HardDrive, Save, Copy, Send, Trash, Trash2,
    Archive,
    GitMerge, // fusion d'un candidat Scout dans le lieu qu'il double (poi-duplicate.js)

    Map, MapPin, MapPinOff, MapPinPlus, NotebookPen, Route, Split, Globe, Compass, Navigation, Navigation2, Waypoints, Layers, Settings2, Monitor,

    Camera, Image, ImageOff, ImagePlus, ImageDown, ImageUp,
    Mic, MicOff, Volume2, Play,

    ShieldAlert, ShieldCheck, ShieldOff, ShieldX,
    AlertTriangle, AlertCircle, Info, Bug, Key, KeyRound,
    Loader2, LoaderCircle, Hourglass, CircleDot,

    Mail, Github, Facebook, QrCode, ScanLine, ScanEye, Smartphone, WifiOff, CloudOff,

    Award, Trophy, Star, StarOff, Rocket, Sparkles, Zap, Crown,
    Bird, Flame, Snowflake, PawPrint, Mountain, Dog, Sprout, Feather, Footprints,

    CircleHelp, Hotel, CarTaxiFront, Car,

    Sun, VolumeX,

    Pencil, Edit3, Printer, Palette, Languages, Paperclip, BookOpen,
    Clock, Calendar, CalendarCheck, CalendarOff, CalendarArrowUp, CalendarArrowDown,
    CalendarClock, Phone, Bookmark, Landmark, Building, Wrench, DoorOpen,
    Ticket, Table, Package, PackageCheck, Server, ServerCog,
    Luggage, Heart, Coffee, Utensils, Ruler,

    SlidersHorizontal, MoreVertical, BadgeCheck, Scale,

    Crosshair, GripVertical, Eraser, ExternalLink, Share2, Share, SquarePlus, BookmarkX,

    Flag,

    Tags,

    Crop,
    Grid2x2, SquareDashed, Hand,

    Pin, PinOff,
};
