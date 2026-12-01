"use client";

import Pagination from "@/components/ui/Pagination";
import { usePagination } from "@/lib/usePagination";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import ProductHistoryModal from "@/components/products/ProductHistoryModal";
import { toast } from "sonner";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Camera, History } from "lucide-react";
import { PageSkeleton } from "@/components/ui/Skeleton";

type Product = {
  id: number;
  name: string;
  unit: string;
  price: number;
  internalPrice?: number | null; // costo promedio ponderado de las compras
  lastCost?: number | null; // costo de la última factura de compra
  stock: number;
  minStock?: number | null; // null = usa el mínimo general
  active: boolean;
  categoryId?: number | null;
  imageUrl?: string | null;
  category?: {
    id: number;
    name: string;
  } | null;
};

type EditForm = {
  name: string;
  unit: string;
  price: string;
  internalPrice: string; // 👈 nuevo
  stock: string;
  minStock: string;
  categoryId: string;
};

type Category = {
  id: number;
  name: string;
};

function ProductThumbnail({ imageUrl, size = "h-14 w-14" }: { imageUrl?: string | null; size?: string }) {
  if (imageUrl) {
    return (
      <img
        src={imageUrl}
        alt=""
        className={`${size} rounded-lg object-cover border border-gray-200 bg-gray-50 shrink-0`}
      />
    );
  }

  return (
    <div className={`${size} rounded-lg border border-gray-200 bg-gray-50 shrink-0 flex items-center justify-center text-gray-300`}>
      <svg xmlns="http://www.w3.org/2000/svg" className="h-1/2 w-1/2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M3 4.5h18M3.75 21h16.5a1.5 1.5 0 001.5-1.5V4.5a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 4.5v15a1.5 1.5 0 001.5 1.5z" />
      </svg>
    </div>
  );
}

export default function AdminProductsPage() {
  const confirmDialog = useConfirm();
  const [items, setItems] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState("");
  const [unit, setUnit] = useState("");
  const [price, setPrice] = useState("");
  const [stock, setStock] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [listCategoryFilter, setListCategoryFilter] = useState("");
  const [listSearchQuery, setListSearchQuery] = useState("");
  const [internalPrice, setInternalPrice] = useState("");
  const [minStock, setMinStock] = useState("");
  const [stockThreshold, setStockThreshold] = useState(5); // mínimo general (Configuración)

  // Verde = ok · ámbar = en o debajo del mínimo · rojo = sin stock
  const productMin = (p: Product) => p.minStock ?? stockThreshold;
  const stockBadgeClass = (p: Product) =>
    p.stock <= 0
      ? "bg-red-100 text-red-700"
      : p.stock <= productMin(p)
      ? "bg-amber-100 text-amber-800 ring-1 ring-amber-300"
      : "bg-green-50 text-green-700";
  const stockBadgeTitle = (p: Product) =>
    `${p.stock <= 0 ? "Sin stock" : p.stock <= productMin(p) ? "Stock bajo" : "Stock ok"} · mínimo ${productMin(p)}${
      p.minStock == null ? " (general)" : ""
    }`;
  const [stats, setStats] = useState<{
    capitalTotal: number;
    saleTotal: number;
    margin: number;
    activeProductsCount: number;
  } | null>(null);

  const [historyProduct, setHistoryProduct] = useState<{ id: number; name: string } | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<EditForm>({
    name: "",
    unit: "",
    price: "",
    internalPrice: "",
    stock: "",
    minStock: "",
    categoryId: "",
  });

  const [showInlineCategoryForm, setShowInlineCategoryForm] = useState(false);
  const [showCategoryManagerForm, setShowCategoryManagerForm] = useState(false);
  const [newCategoryName, setNewCategoryName]= useState("");
  const [savingCategory, setSavingCategory] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<number | null>(null);
  const [editingCategoryName, setEditingCategoryName] = useState("");
  const [includeOutOfStock, setIncludeOutOfStock] = useState(false);
  const [downloadingCatalog, setDownloadingCatalog] = useState(false);
  const [selectedForCatalog, setSelectedForCatalog] = useState<Set<number>>(new Set());
  const [downloadingSelectedCatalog, setDownloadingSelectedCatalog] = useState(false);


  const load = async () => {
    setLoading(true);
    try {
      const [productsRes, categoriesRes, capitalRes, stockRes] = await Promise.all([
        apiFetch("/api/products/admin"),
        apiFetch("/api/categories"),
        apiFetch("/api/products/admin/capital"),
        apiFetch("/api/settings/stock"),
      ]);
      const stockData = await stockRes.json().catch(() => null);
      if (stockRes.ok && typeof stockData?.threshold === "number") setStockThreshold(stockData.threshold);

      const productsData = await productsRes.json().catch(() => []);
      const categoriesData = await categoriesRes.json().catch(() => []);
      const capitalData = await capitalRes.json().catch(() => null);

      setItems(Array.isArray(productsData) ? productsData : []);
      setCategories(Array.isArray(categoriesData) ? categoriesData : []);
      setStats(capitalRes.ok && capitalData ? capitalData : null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const create = async () => {
    try {
      const res = await apiFetch("/api/products/admin", {
        method: "POST",
        body: JSON.stringify({
          name,
          unit,
          price: Number(price),
          internalPrice: internalPrice ? Number(internalPrice) : null, // 👈 nuevo
          stock: Number(stock),
          minStock: minStock.trim() === "" ? null : Number(minStock),
          categoryId: categoryId ? Number(categoryId) : null,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        toast.error(data?.error || "Error creando producto");
        return;
      }

      if (imageFile) {
        const formData = new FormData();
        formData.append("image", imageFile);

        const imgRes = await apiFetch(`/api/products/admin/${data.id}/image`, {
          method: "POST",
          headers: {}, // 👈 importante: sacamos el Content-Type para que el navegador ponga el boundary correcto de multipart
          body: formData,
        });

        const imgData = await imgRes.json().catch(() => ({}));

        if (!imgRes.ok) {
          toast.error(imgData?.error || "Producto creado, pero falló la subida de la foto");
        }
      }

      setName("");
      setUnit("");
      setPrice("");
      setInternalPrice(""); 
      setStock("");
      setMinStock("");
      setCategoryId("");
      setImageFile(null);
      setImagePreview(null);
      toast.success("Producto creado");
      await load();
    } catch (error) {
      console.error(error);
      toast.error("Error de red al crear producto");
    }
  };

  const toggleActive = async (p: Product) => {
    try {
      const res = await apiFetch(`/api/products/admin/${p.id}`, {
        method: "PATCH",
        body: JSON.stringify({ active: !p.active }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        toast.error(data?.error || "Error actualizando producto");
        return;
      }

      await load();
    } catch (error) {
      console.error(error);
      toast.error("Error de red al actualizar producto");
    }
  };

  const startEdit = (p: Product) => {
    setEditingId(p.id);
    setEditForm({
      name: p.name,
      unit: p.unit,
      price: String(p.price),
      internalPrice: p.internalPrice != null ? String(p.internalPrice) : "",
      stock: String(p.stock),
      minStock: p.minStock != null ? String(p.minStock) : "",
      categoryId: p.categoryId ? String(p.categoryId) : "",
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditForm({
      name: "",
      unit: "",
      price: "",
      internalPrice: "",
      stock: "",
      minStock: "",
      categoryId: "",
    });
  };

  const saveEdit = async (id: number) => {
    try {
      const res = await apiFetch(`/api/products/admin/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editForm.name,
          unit: editForm.unit,
          price: Number(editForm.price),
          internalPrice: editForm.internalPrice ? Number(editForm.internalPrice) : null,
          stock: Number(editForm.stock),
          minStock: editForm.minStock.trim() === "" ? null : Number(editForm.minStock),
          categoryId: editForm.categoryId ? Number(editForm.categoryId) : null,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        toast.error(data?.error || "Error guardando cambios");
        return;
      }

      cancelEdit();
      await load();
    } catch (error) {
      console.error(error);
      toast.error("Error de red al guardar cambios");
    }
  };

  const removeProduct = async (id: number) => {
    const ok = await confirmDialog({
      title: "¿Eliminar este producto?",
      message: "Esta acción no se puede deshacer.",
      confirmText: "Eliminar",
      danger: true,
    });
    if (!ok) return;

    try {
      const res = await apiFetch(`/api/products/admin/${id}`, {
        method: "DELETE",
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        toast.error(data?.error || "Error eliminando producto");
        return;
      }

      setItems((prev) => prev.filter((item) => item.id !== id));
      toast.success("Producto eliminado");
    } catch (error) {
      console.error(error);
      toast.error("Error eliminando producto");
    }
  };

  const uploadImageForProduct = async (productId: number, file: File) => {
    try {
      const formData = new FormData();
      formData.append("image", file);

      const res = await apiFetch(`/api/products/admin/${productId}/image`, {
        method: "POST",
        body: formData,
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        toast.error(data?.error || "Error subiendo la foto");
        return;
      }

      setItems((prev) => prev.map((item) => (item.id === productId ? data : item)));
      toast.success("Foto actualizada");
    } catch (error) {
      console.error(error);
      toast.error("Error de red al subir la foto");
    }
  };

  const createCategory = async () => {
    const cleanName = newCategoryName.trim();
    if (!cleanName) {
      toast.error("Escribí un nombre para la categoría");
      return;
    }

    setSavingCategory(true);

    try {
      const res = await apiFetch("/api/categories", {
        method: "POST",
        body: JSON.stringify({
          name: cleanName,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        toast.error(data?.error || "Error creando categoría");
        return;
      }

      setCategories((prev) => 
        [...prev, data].sort((a, b) => a.name.localeCompare(b.name)));
      setCategoryId(String(data.id));
      setNewCategoryName("");
      setShowInlineCategoryForm(false);
      setShowCategoryManagerForm(false);
      toast.success("Categoría creada");
    } catch (error) {
      console.error(error);
      toast.error("Error creando categoría");
    } finally {
      setSavingCategory(false);
    }
  };

  const saveCategoryEdit = async (id: number) => {
    const cleanName = editingCategoryName.trim();

    if (!cleanName) {
      toast.error("Escribí un nombre para la categoría");
      return;
    }

    try {
      const res = await apiFetch(`/api/categories/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: cleanName }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        toast.error(data?.error || "Error actualizando categoría");
        return;
      }

      setCategories((prev) =>
        prev
          .map((cat) => (cat.id === id ? data : cat))
          .sort((a, b) => a.name.localeCompare(b.name))
      );

      setItems((prev) =>
        prev.map((item) =>
          item.category?.id === id
            ? {
                ...item,
                category: {
                  ...item.category,
                  name: data.name,
                },
              }
            : item
        )
      );

      setEditingCategoryId(null);
      setEditingCategoryName("");
      toast.success("Categoría actualizada");
    } catch (error) {
      console.error(error);
      toast.error("Error actualizando categoría");
    }
  };

  // Catálogo en PDF para clientes (con fotos y precios de lista)
  const downloadCatalog = async () => {
    setDownloadingCatalog(true);
    try {
      const res = await apiFetch(`/api/catalog/pdf?includeOutOfStock=${includeOutOfStock}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data?.error || "No se pudo generar el catálogo");
        return;
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `catalogo-morticia-${new Date().toLocaleDateString("en-CA")}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      console.error(error);
      toast.error("Error de red al generar el catálogo");
    } finally {
      setDownloadingCatalog(false);
    }
  };

  const toggleCatalogSelection = (id: number) => {
    setSelectedForCatalog((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const clearCatalogSelection = () => setSelectedForCatalog(new Set());

  // Catálogo en PDF de solo los productos elegidos a mano (ej: para un cliente puntual)
  const downloadSelectedCatalog = async () => {
    if (selectedForCatalog.size === 0) return;
    setDownloadingSelectedCatalog(true);
    try {
      const ids = [...selectedForCatalog].join(",");
      const res = await apiFetch(`/api/catalog/pdf?productIds=${ids}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data?.error || "No se pudo generar el catálogo de seleccionados");
        return;
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `catalogo-morticia-seleccion-${new Date().toLocaleDateString("en-CA")}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      console.error(error);
      toast.error("Error de red al generar el catálogo");
    } finally {
      setDownloadingSelectedCatalog(false);
    }
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
  const file = e.target.files?.[0];
  if (!file) {
    setImageFile(null);
    setImagePreview(null);
    return;
  }

  setImageFile(file);
  setImagePreview(URL.createObjectURL(file));
};

const removeCategory = async (id: number) => {
  const ok = await confirmDialog({
    title: "¿Eliminar esta categoría?",
    confirmText: "Eliminar",
    danger: true,
  });
  if (!ok) return;

  try {
    const res = await apiFetch(`/api/categories/${id}`, {
      method: "DELETE",
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      toast.error(data?.error || "Error eliminando categoría");
      return;
    }

    setCategories((prev) => prev.filter((cat) => cat.id !== id));

    if (categoryId === String(id)) {
      setCategoryId("");
    }

    if (editForm.categoryId === String(id)) {
      setEditForm((prev) => ({ ...prev, categoryId: "" }));
    }

    toast.success("Categoría eliminada");
  } catch (error) {
    console.error(error);
    toast.error("Error eliminando categoría");
  }
};

const filteredItems = items.filter((p) => {
  const matchesCategory = !listCategoryFilter || String(p.categoryId ?? "") === listCategoryFilter;
  const matchesSearch = !listSearchQuery.trim() || p.name.toLowerCase().includes(listSearchQuery.trim().toLowerCase());
  return matchesCategory && matchesSearch;
});
// de a 25 productos; vuelve a la página 1 al cambiar la búsqueda o la categoría
const productsPage = usePagination(filteredItems, 25, [listCategoryFilter, listSearchQuery]);


  if (loading) return <PageSkeleton />;

return (
  <div className="min-h-screen bg-gradient-to-b from-amber-50 via-white to-white p-6 space-y-6">
    {/* Header */}
    <div className="rounded-2xl border border-amber-200 bg-white shadow-sm overflow-hidden">
      <div className="h-2 bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500" />
      <div className="flex flex-wrap items-center gap-3 p-4 md:gap-4 md:p-6">
        <img
          src="/logo2.jpeg"
          alt="Morticia"
          className="w-18 h-18 md:w-18 md:h-18 rounded-lg object-cover border border-gray-200"
        />
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-gray-900">
            Productos
          </h1>
          <p className="mt-1 text-sm text-gray-700">
            Administración del catálogo de Morticia-SAS
          </p>
        </div>
        <div className="ml-auto flex flex-col items-end gap-2">
          <button
            onClick={downloadCatalog}
            disabled={downloadingCatalog}
            className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-gray-950 hover:bg-amber-600 disabled:opacity-60"
          >
            {downloadingCatalog ? "Generando catálogo..." : "Descargar catálogo (PDF)"}
          </button>
          <label className="flex items-center gap-2 text-xs text-gray-600">
            <input
              type="checkbox"
              checked={includeOutOfStock}
              onChange={(e) => setIncludeOutOfStock(e.target.checked)}
            />
            Incluir productos sin stock
          </label>
          <button
            onClick={downloadSelectedCatalog}
            disabled={downloadingSelectedCatalog || selectedForCatalog.size === 0}
            className="rounded-xl border border-amber-300 px-4 py-2 text-sm font-semibold text-amber-700 hover:bg-amber-50 disabled:opacity-40"
            title={selectedForCatalog.size === 0 ? "Marcá productos en la lista para armar un catálogo a medida" : undefined}
          >
            {downloadingSelectedCatalog
              ? "Generando..."
              : `Descargar catálogo de seleccionados${selectedForCatalog.size > 0 ? ` (${selectedForCatalog.size})` : ""}`}
          </button>
          {selectedForCatalog.size > 0 && (
            <button onClick={clearCatalogSelection} className="text-xs text-gray-500 hover:underline">
              Limpiar selección
            </button>
          )}
        </div>
      </div>
    </div>
    {stats !== null && (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-gray-800 bg-gray-900 shadow-sm p-5">
          <p className="text-sm text-gray-400">Capital invertido en stock</p>
          <p className="mt-1 text-2xl md:text-3xl font-bold text-amber-400">
            ${stats.capitalTotal.toLocaleString("es-AR", { minimumFractionDigits: 2 })}
          </p>
          <p className="mt-1 text-xs text-gray-500">Costo interno × stock</p>
        </div>

        <div className="rounded-2xl border border-gray-800 bg-gray-900 shadow-sm p-5">
          <p className="text-sm text-gray-400">Valor de venta del stock</p>
          <p className="mt-1 text-2xl md:text-3xl font-bold text-white">
            ${stats.saleTotal.toLocaleString("es-AR", { minimumFractionDigits: 2 })}
          </p>
          <p className="mt-1 text-xs text-gray-500">Precio de lista × stock</p>
        </div>

        <div className="rounded-2xl border border-gray-800 bg-gray-900 shadow-sm p-5">
          <p className="text-sm text-gray-400">Margen potencial</p>
          <p
            className={`mt-1 text-2xl md:text-3xl font-bold ${
              stats.margin >= 0 ? "text-green-400" : "text-red-400"
            }`}
          >
            ${stats.margin.toLocaleString("es-AR", { minimumFractionDigits: 2 })}
          </p>
          <p className="mt-1 text-xs text-gray-500">
            {stats.activeProductsCount} {stats.activeProductsCount === 1 ? "producto activo" : "productos activos"}
          </p>
        </div>
      </div>
    )}

    {/* Crear producto */}
    <div className="rounded-2xl border border-gray-200 bg-white shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b bg-gray-900">
        <h2 className="font-semibold text-white">Crear producto</h2>
        <p className="text-sm text-gray-300">
          Agregá nuevos productos al catálogo
        </p>
      </div>

      <div className="p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-6 items-start">
          <input
            className="border border-gray-300 bg-white px-3 py-2 rounded-lg text-gray-900 placeholder:text-gray-400"
            placeholder="Nombre"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />

          <input
            className="border border-gray-300 bg-white px-3 py-2 rounded-lg text-gray-900 placeholder:text-gray-400"
            placeholder="Unidad (ej: caja x 50)"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
          />

          <input
            className="border border-gray-300 bg-white px-3 py-2 rounded-lg text-gray-900 placeholder:text-gray-400"
            placeholder="Precio"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />

          <input 
            className="border border-gray-300 bg-white px-3 py-2 rounded-lg text-gray-900 placeholder:text-gray-400"
            placeholder="Precio costo"
            value={internalPrice}
            onChange={(e) => setInternalPrice(e.target.value)}
          />

          <input
            className="border border-gray-300 bg-white px-3 py-2 rounded-lg text-gray-900 placeholder:text-gray-400"
            placeholder="Stock"
            value={stock}
            onChange={(e) => setStock(e.target.value)}
          />

          <input
            className="border border-gray-300 bg-white px-3 py-2 rounded-lg text-gray-900 placeholder:text-gray-400"
            placeholder={`Stock mínimo (vacío = ${stockThreshold})`}
            title="Debajo de este número el producto aparece en Stock bajo. Vacío = usa el mínimo general de Configuración."
            value={minStock}
            onChange={(e) => setMinStock(e.target.value)}
          />

          <div className="space-y-2">
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleImageChange}
              className="w-full text-sm text-gray-700 file:mr-3 file:rounded-lg file:border-0 file:bg-amber-100 file:px-3 file:py-2 file:text-amber-800 file:font-medium hover:file:bg-amber-200"
            />
            {imagePreview && (
              <img
                src={imagePreview}
                alt="Preview"
                className="h-16 w-16 rounded-lg object-cover border border-gray-200"
              />
            )}
          </div>

          <div className="space-y-2">
            <select
              className="w-full border border-gray-300 bg-white px-3 py-2 rounded-lg text-gray-900"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              <option value="">Seleccionar categoría</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>

            {!showInlineCategoryForm ? (
              <button
                type="button"
                onClick={() => setShowInlineCategoryForm(true)}
                className="text-xs font-medium text-amber-700 hover:text-amber-800"
              >
                + Nueva categoría
              </button>
            ) : (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="Nombre de categoría"
                  className="flex-1 border border-gray-300 bg-white px-3 py-2 rounded-lg text-sm text-gray-900 placeholder:text-gray-400"
                />

                <button
                  type="button"
                  onClick={createCategory}
                  disabled={savingCategory}
                  className="rounded-lg bg-amber-500 px-3 py-2 text-sm font-medium text-gray-950 hover:bg-amber-600 disabled:opacity-60"
                >
                  {savingCategory ? "..." : "Guardar"}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowInlineCategoryForm(false);
                    setNewCategoryName("");
                  }}
                  className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>

          <button
            className="w-full md:w-auto rounded-lg px-4 py-2 font-medium bg-amber-500 hover:bg-amber-600 text-gray-950 transition"
            onClick={create}
          >
            Crear
          </button>
        </div>
      </div>
    </div>

    {/* Gestión de categorías */}
    <div className="rounded-2xl border border-gray-200 bg-white shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b bg-gray-50">
        <h2 className="font-semibold text-gray-900">Categorías</h2>
        <p className="text-sm text-gray-600">
          Creá, editá o eliminá categorías del catálogo
        </p>
      </div>

      <div className="p-5 space-y-4">
        {!showCategoryManagerForm ? (
          <button
            type="button"
            onClick={() => setShowCategoryManagerForm(true)}
            className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-gray-950 hover:bg-amber-600"
          >
            + Nueva categoría
          </button>
        ) : (
          <div className="flex flex-col gap-2 md:flex-row">
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="Nombre de categoría"
              className="flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
            />

            <button
              type="button"
              onClick={createCategory}
              disabled={savingCategory}
              className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-gray-950 hover:bg-amber-600 disabled:opacity-60"
            >
              {savingCategory ? "Guardando..." : "Guardar"}
            </button>

            <button
              type="button"
              onClick={() => {
                setShowCategoryManagerForm(false);
                setNewCategoryName("");
              }}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
            >
              Cancelar
            </button>
          </div>
        )}

        {categories.length === 0 ? (
          <div className="text-sm text-gray-500">No hay categorías todavía.</div>
        ) : (
          <div className="space-y-2">
            {categories.map((cat) => {
              const isEditingCategory = editingCategoryId === cat.id;

              return (
                <div
                  key={cat.id}
                  className="flex flex-col gap-2 rounded-xl border border-gray-200 bg-white p-3 md:flex-row md:items-center md:justify-between"
                >
                  {isEditingCategory ? (
                    <input
                      type="text"
                      value={editingCategoryName}
                      onChange={(e) => setEditingCategoryName(e.target.value)}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 md:max-w-sm"
                    />
                  ) : (
                    <span className="font-medium text-gray-900">{cat.name}</span>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {isEditingCategory ? (
                      <>
                        <button
                          type="button"
                          onClick={() => saveCategoryEdit(cat.id)}
                          className="rounded-lg bg-black px-3 py-2 text-xs text-white"
                        >
                          Guardar
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setEditingCategoryId(null);
                            setEditingCategoryName("");
                          }}
                          className="rounded-lg border border-gray-300 px-3 py-2 text-xs text-gray-700 hover:bg-gray-50"
                        >
                          Cancelar
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCategoryId(cat.id);
                            setEditingCategoryName(cat.name);
                          }}
                          className="rounded-lg border border-amber-300 px-3 py-2 text-xs text-amber-700 hover:bg-amber-50"
                        >
                          Renombrar
                        </button>

                        <button
                          type="button"
                          onClick={() => removeCategory(cat.id)}
                          className="rounded-lg border border-red-200 px-3 py-2 text-xs text-red-600 hover:bg-red-50"
                        >
                          Eliminar
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>

    {/* Lista */}
    <div className="rounded-2xl border border-gray-200 bg-white shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b bg-gray-50 space-y-3">
        <div>
          <h2 className="font-semibold text-gray-900">Listado de productos</h2>
          <p className="text-sm text-gray-600">
            Edita nombre, unidad, categoría, precio, stock y activación
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            placeholder="Buscar por nombre..."
            value={listSearchQuery}
            onChange={(e) => setListSearchQuery(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400"
          />

          <label className="text-sm font-medium text-gray-700">Categoría:</label>
          <select
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
            value={listCategoryFilter}
            onChange={(e) => setListCategoryFilter(e.target.value)}
          >
            <option value="">Todas las categorías</option>
            {categories.map((cat) => (
              <option key={cat.id} value={String(cat.id)}>
                {cat.name}
              </option>
            ))}
          </select>

          {(listCategoryFilter || listSearchQuery) && (
            <span className="text-xs text-gray-500">
              {filteredItems.length} {filteredItems.length === 1 ? "producto" : "productos"}
            </span>
          )}
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <div className="p-6 text-center text-gray-600">
          {listCategoryFilter || listSearchQuery
            ? "No hay productos que coincidan con la búsqueda."
            : "No hay productos todavía."}
        </div>
      ) : (
        <>
          {/* Mobile */}
          <div className="divide-y md:hidden">
            {productsPage.items.map((p) => {
              const isEditing = editingId === p.id;

              return (
                <div key={p.id} className="p-4 space-y-3">
                  {isEditing ? (
                    <>
                      <input
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-gray-900"
                        value={editForm.name}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, name: e.target.value }))
                        }
                      />

                      <input
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-gray-900"
                        value={editForm.unit}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, unit: e.target.value }))
                        }
                      />

                      <input
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-gray-900"
                        value={editForm.price}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, price: e.target.value }))
                        }
                      />

                      <input
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-gray-900"
                        value={editForm.internalPrice}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, internalPrice: e.target.value }))
                        }
                      />

                      <input
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-gray-900"
                        value={editForm.stock}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, stock: e.target.value }))
                        }
                      />

                      <input
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-gray-900 placeholder:text-gray-400"
                        placeholder={`Stock mínimo (vacío = ${stockThreshold})`}
                        value={editForm.minStock}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, minStock: e.target.value }))
                        }
                      />

                      <select
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-gray-900"
                        value={editForm.categoryId}
                        onChange={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            categoryId: e.target.value,
                          }))
                        }
                      >
                        <option value="">Seleccionar categoría</option>
                        {categories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                          </option>
                        ))}
                      </select>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={selectedForCatalog.has(p.id)}
                          onChange={() => toggleCatalogSelection(p.id)}
                          title="Incluir en el catálogo de seleccionados"
                          className="h-4 w-4 shrink-0 accent-amber-500"
                        />
                        <ProductThumbnail imageUrl={p.imageUrl} size="h-14 w-14" />
                        <div className="font-semibold text-gray-900">{p.name}</div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-sm">
                        <div className="text-gray-500">Unidad</div>
                        <div className="text-right text-gray-900">{p.unit}</div>

                        <div className="text-gray-500">Categoría</div>
                        <div className="text-right text-gray-900">
                          {p.category?.name || "Sin categoría"}
                        </div>

                        <div className="text-gray-500">Precio</div>
                        <div className="text-right text-gray-900">
                          ${Number(p.price).toLocaleString()}
                        </div>

                        <div className="text-gray-500">Precio costo</div>
                        <div className="text-right text-gray-900">
                          {p.internalPrice != null ? `$${Number(p.internalPrice).toLocaleString()}` : "N/A"}
                        </div>

                        {p.lastCost != null && p.lastCost !== p.internalPrice && (
                          <>
                            <div className="text-gray-500">Última compra</div>
                            <div className="text-right text-gray-900">${Number(p.lastCost).toLocaleString()}</div>
                          </>
                        )}

                        <div className="text-gray-500">Stock</div>
                        <div className="text-right">
                          <span
                            className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${stockBadgeClass(p)}`}
                          title={stockBadgeTitle(p)}
                          >
                            {p.stock}
                          </span>
                        </div>

                        <div className="text-gray-500">Activo</div>
                        <div className="text-right">
                          <button
                            className={`px-3 py-1 rounded-lg border text-xs font-semibold transition ${
                              p.active
                                ? "bg-green-50 border-green-200 text-green-700 hover:bg-green-100"
                                : "bg-red-50 border-red-200 text-red-700 hover:bg-red-100"
                            }`}
                            onClick={() => toggleActive(p)}
                          >
                            {p.active ? "ON" : "OFF"}
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  <div className="flex flex-wrap justify-end gap-2 pt-2">
                    {isEditing ? (
                      <>
                        <button className="px-3 py-2 rounded-lg bg-black text-white text-xs" onClick={() => saveEdit(p.id)}>
                          Guardar
                        </button>
                        <button className="px-3 py-2 rounded-lg border text-xs text-gray-700" onClick={cancelEdit}>
                          Cancelar
                        </button>
                      </>
                    ) : (
                      <>
                        <label className="cursor-pointer px-3 py-2 rounded-lg border border-blue-200 text-blue-700 text-xs hover:bg-blue-50">
                          {p.imageUrl ? "Cambiar foto" : "Agregar foto"}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) uploadImageForProduct(p.id, file);
                              e.target.value = "";
                            }}
                          />
                        </label>
                        <button className="px-3 py-2 rounded-lg border border-gray-300 text-gray-700 text-xs hover:bg-gray-50" onClick={() => setHistoryProduct({ id: p.id, name: p.name })}>
                          Historial
                        </button>
                        <button className="px-3 py-2 rounded-lg border border-amber-300 text-amber-700 text-xs hover:bg-amber-50" onClick={() => startEdit(p)}>
                          Editar
                        </button>
                        <button className="px-3 py-2 rounded-lg border border-red-200 text-red-600 text-xs hover:bg-red-50" onClick={() => removeProduct(p.id)}>
                          Eliminar
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop */}
          <div className="hidden md:block overflow-x-auto">
            <div className="min-w-[980px]">
              <div
                className="grid gap-2 px-4 py-3 border-b font-semibold text-sm bg-amber-50 text-gray-800"
                style={{ gridTemplateColumns: "repeat(14, minmax(0, 1fr))" }}
              >
                <div className="col-span-3">Nombre</div>
                <div className="col-span-1">Unidad</div>
                <div className="col-span-2">Categoría</div>
                <div className="col-span-1">Precio</div>
                <div className="col-span-2 text-amber-700">Costo promedio</div>
                <div className="col-span-1">Stock</div>
                <div className="col-span-1 text-right">Act.</div>
                <div className="col-span-3 text-right">Acciones</div>
              </div>

              {productsPage.items.map((p, idx) => {
                const isEditing = editingId === p.id;

                return (
                  <div
                    key={p.id}
                    className={`grid gap-2 px-4 py-3 border-b text-sm items-center ${
                      idx % 2 === 0 ? "bg-white" : "bg-gray-50/60"
                    }`}
                    style = {{ gridTemplateColumns: "repeat(14, minmax(0, 1fr))" }}
                  >
                    <div className="col-span-3">
                      {isEditing ? (
                        <input
                          className="w-full border border-gray-300 rounded-lg px-2 py-1 text-gray-900"
                          value={editForm.name}
                          onChange={(e) =>
                            setEditForm((prev) => ({ ...prev, name: e.target.value }))
                          }
                        />
                      ) : (
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={selectedForCatalog.has(p.id)}
                            onChange={() => toggleCatalogSelection(p.id)}
                            title="Incluir en el catálogo de seleccionados"
                            className="h-4 w-4 shrink-0 accent-amber-500"
                          />
                          <ProductThumbnail imageUrl={p.imageUrl} size="h-9 w-9" />
                          <span className="font-medium text-gray-900 truncate">{p.name}</span>
                        </div>
                      )}
                    </div>

                    <div className="col-span-1">
                      {isEditing ? (
                        <input
                          className="w-full border border-gray-300 rounded-lg px-2 py-1 text-gray-900"
                          value={editForm.unit}
                          onChange={(e) =>
                            setEditForm((prev) => ({ ...prev, unit: e.target.value }))
                          }
                        />
                      ) : (
                        <span className="text-gray-700">{p.unit}</span>
                      )}
                    </div>

                    <div className="col-span-2">
                      {isEditing ? (
                        <select
                          className="w-full border border-gray-300 rounded-lg px-2 py-1 text-gray-900"
                          value={editForm.categoryId}
                          onChange={(e) =>
                            setEditForm((prev) => ({
                              ...prev,
                              categoryId: e.target.value,
                            }))
                          }
                        >
                          <option value="">Seleccionar categoría</option>
                          {categories.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-gray-900">
                          {p.category?.name || "Sin categoría"}
                        </span>
                      )}
                    </div>

                    <div className="col-span-1">
                      {isEditing ? (
                        <input
                          className="w-full border border-gray-300 rounded-lg px-2 py-1 text-gray-900"
                          value={editForm.price}
                          onChange={(e) =>
                            setEditForm((prev) => ({ ...prev, price: e.target.value }))
                          }
                        />
                      ) : (
                        <span className="text-gray-900">
                          ${Number(p.price).toLocaleString()}
                        </span>
                      )}
                    </div>

                    <div className="col-span-2">
                      {isEditing ? (
                        <input
                          className="w-full border border-amber-300 bg-amber-50 rounded-lg px-2 py-1 text-gray-900"
                          value={editForm.internalPrice}
                          onChange={(e) =>
                            setEditForm((prev) => ({ ...prev, internalPrice: e.target.value }))
                          }
                        />
                      ) : (
                        <span className="text-amber-700 font-medium" title="Costo promedio de las compras">
                          {p.internalPrice != null ? `$${Number(p.internalPrice).toLocaleString()}` : "—"}
                          {p.lastCost != null && p.lastCost !== p.internalPrice && (
                            <span className="block text-xs font-normal text-gray-500">
                              últ. compra ${Number(p.lastCost).toLocaleString()}
                            </span>
                          )}
                        </span>
                      )}
                    </div>

                    <div className="col-span-1">
                      {isEditing ? (
                        <div className="space-y-1">
                          <input
                            className="w-full border border-gray-300 rounded-lg px-2 py-1 text-gray-900"
                            value={editForm.stock}
                            title="Stock"
                            onChange={(e) =>
                              setEditForm((prev) => ({ ...prev, stock: e.target.value }))
                            }
                          />
                          <input
                            className="w-full border border-gray-300 rounded-lg px-2 py-1 text-xs text-gray-900 placeholder:text-gray-400"
                            placeholder={`mín ${stockThreshold}`}
                            title="Stock mínimo (vacío = mínimo general)"
                            value={editForm.minStock}
                            onChange={(e) =>
                              setEditForm((prev) => ({ ...prev, minStock: e.target.value }))
                            }
                          />
                        </div>
                      ) : (
                        <span
                          className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${stockBadgeClass(p)}`}
                        title={stockBadgeTitle(p)}
                        >
                          {p.stock}
                        </span>
                      )}
                    </div>

                    <div className="col-span-1 flex justify-end">
                      <button
                        className={`px-3 py-1 rounded-lg border text-xs font-semibold transition ${
                          p.active
                            ? "bg-green-50 border-green-200 text-green-700 hover:bg-green-100"
                            : "bg-red-50 border-red-200 text-red-700 hover:bg-red-100"
                        }`}
                        onClick={() => toggleActive(p)}
                      >
                        {p.active ? "ON" : "OFF"}
                      </button>
                    </div>

                    <div className="col-span-3 flex justify-end gap-1">
                      {isEditing ? (
                        <>
                          <button className="px-3 py-1 rounded-lg bg-black text-white text-xs" onClick={() => saveEdit(p.id)}>
                            Guardar
                          </button>
                          <button className="px-3 py-1 rounded-lg border text-xs text-gray-700" onClick={cancelEdit}>
                            Cancelar
                          </button>
                        </>
                      ) : (
                        <>
                          <label className="cursor-pointer flex items-center justify-center h-7 w-7 rounded-lg border border-blue-200 text-blue-700 hover:bg-blue-50" title={p.imageUrl ? "Cambiar foto" : "Agregar foto"}>
                            <Camera className="h-4 w-4" />
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) uploadImageForProduct(p.id, file);
                                e.target.value = "";
                              }}
                            />
                          </label>
                          <button className="flex items-center justify-center h-7 w-7 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50" title="Historial de precios y stock" onClick={() => setHistoryProduct({ id: p.id, name: p.name })}>
                            <History className="h-4 w-4" />
                          </button>
                          <button className="px-2 py-1 rounded-lg border border-amber-300 text-amber-700 text-xs hover:bg-amber-50" onClick={() => startEdit(p)}>
                            Editar
                          </button>
                          <button className="px-2 py-1 rounded-lg border border-red-200 text-red-600 text-xs hover:bg-red-50" onClick={() => removeProduct(p.id)}>
                            Eliminar
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <Pagination
            className="border-t px-4 py-3"
            page={productsPage.page}
            totalPages={productsPage.totalPages}
            total={productsPage.total}
            pageSize={productsPage.pageSize}
            onChange={productsPage.setPage}
          />
        </>
      )}
    </div>
    <ProductHistoryModal product={historyProduct} onClose={() => setHistoryProduct(null)} />
  </div>
);
}
          
            