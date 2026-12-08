import fs from "node:fs/promises";
import Papa from "papaparse";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { englishById } from "./english_content.mjs";

const outputPath = new URL("../chino_flashcards.csv", import.meta.url);

const rows = [
  ["FC001", "palabra", "pronombres", "我", "wǒ", "yo", "Pronombre personal de primera persona del singular.", "我是学生。", "Wǒ shì xuésheng.", "Soy estudiante.", "1-3", "pronombre;basico"],
  ["FC002", "palabra", "pronombres", "你", "nǐ", "tú", "Pronombre informal de segunda persona del singular.", "你叫什么名字？", "Nǐ jiào shénme míngzi?", "¿Cómo te llamas?", "1-3", "pronombre;basico"],
  ["FC003", "palabra", "pronombres", "您", "nín", "usted", "Forma respetuosa de «tú», usada con personas mayores o en situaciones formales.", "您最近怎么样？", "Nín zuìjìn zěnmeyàng?", "¿Cómo está usted últimamente?", "1-4", "pronombre;formal;cortesia"],
  ["FC004", "palabra", "pronombres", "他", "tā", "él", "Pronombre masculino de tercera persona del singular.", "他姓吴。", "Tā xìng Wú.", "Él se apellida Wu.", "1;4;8", "pronombre"],
  ["FC005", "palabra", "pronombres", "她", "tā", "ella", "Pronombre femenino de tercera persona del singular; se pronuncia igual que 他.", "她是Fátima。", "Tā shì Fátima.", "Ella es Fátima.", "1;5;9", "pronombre"],
  ["FC006", "palabra", "pronombres", "它", "tā", "pronombre para animales y cosas", "Pronombre de tercera persona para animales u objetos; se pronuncia igual que 他 y 她.", "它很好。", "Tā hěn hǎo.", "Está muy bien.", "1-2", "pronombre;animales;objetos"],
  ["FC007", "palabra", "pronombres", "们", "men", "sufijo de plural", "Se añade sobre todo a pronombres y sustantivos de persona; no es un plural general para objetos.", "你们", "nǐmen", "vosotros / ustedes", "1-2;6;15", "gramatica;plural"],
  ["FC008", "palabra", "pronombres", "我们", "wǒmen", "nosotros / nosotras", "Plural de 我.", "我们是学生。", "Wǒmen shì xuésheng.", "Somos estudiantes.", "1;4-5", "pronombre;plural"],
  ["FC009", "palabra", "pronombres", "你们", "nǐmen", "vosotros / ustedes", "Plural de 你.", "你们最近怎么样？", "Nǐmen zuìjìn zěnmeyàng?", "¿Cómo estáis últimamente? / ¿Cómo están ustedes últimamente?", "3-5;9", "pronombre;plural"],
  ["FC010", "concepto", "pronombres", "他／她／它", "tā / tā / tā", "¿Qué diferencia hay entre 他, 她 y 它?", "Los tres se pronuncian tā. Al escribir, 他 es «él», 她 es «ella» y 它 se usa para animales o cosas.", "他、她、它都读 tā。", "Tā, tā, tā dōu dú tā.", "Los tres caracteres se leen tā.", "1-2", "pronunciacion;pronombre"],

  ["FC011", "concepto", "caracteres", "笔顺", "bǐshùn", "¿En qué orden se escriben los trazos del carácter 十?", "Primero el trazo horizontal y después el vertical.", "十", "shí", "En 十, el trazo horizontal va antes que el vertical.", "1-3", "escritura;trazos"],
  ["FC012", "palabra", "basico", "学生", "xuésheng", "estudiante", "Persona que estudia.", "我是学生。", "Wǒ shì xuésheng.", "Soy estudiante.", "1-3", "persona;estudio"],
  ["FC013", "palabra", "saludos", "最近", "zuìjìn", "últimamente / recientemente", "Se refiere a un periodo cercano al momento actual.", "你最近怎么样？", "Nǐ zuìjìn zěnmeyàng?", "¿Cómo estás últimamente?", "3-5", "tiempo;saludo"],
  ["FC014", "frase", "descripcion", "还行", "hái xíng", "bastante bien / no está mal", "Respuesta informal para decir que algo está aceptablemente bien.", "我还行。", "Wǒ hái xíng.", "Estoy bastante bien.", "3-5", "estado;respuesta"],
  ["FC015", "palabra", "basico", "这", "zhè", "este / esta / esto", "Señala algo cercano.", "这是谁的名字？", "Zhè shì shéi de míngzi?", "¿De quién es este nombre?", "8-9", "demostrativo;basico"],
  ["FC016", "palabra", "bebidas", "牛奶", "niúnǎi", "leche", "Literalmente significa «leche de vaca».", "我喝牛奶。", "Wǒ hē niúnǎi.", "Bebo leche.", "14", "bebida;basico"],
  ["FC017", "palabra", "acciones", "喝", "hē", "beber", "Verbo usado para tomar líquidos.", "喝牛奶", "hē niúnǎi", "beber leche", "14", "verbo;bebida"],
  ["FC018", "palabra", "familia", "儿子", "érzi", "hijo", "Forma habitual de decir «hijo».", "他是我儿子。", "Tā shì wǒ érzi.", "Él es mi hijo.", "6-7", "familia;persona"],
  ["FC019", "concepto", "caracteres", "部首", "bùshǒu", "¿Qué es un radical y para qué sirve?", "Es el componente usado para clasificar y buscar un carácter en el diccionario.", "你 → 亻", "nǐ → rén", "En 你, el radical de clasificación es 亻.", "3", "radical;diccionario"],
  ["FC020", "palabra", "caracteres", "部首", "bùshǒu", "radical", "Componente usado para clasificar y buscar un carácter en el diccionario.", "你 → 亻", "nǐ → rén", "En 你, el radical es 亻.", "3", "radical;diccionario"],
  ["FC021", "palabra", "radicales", "人／亻", "rén", "persona (carácter y sus formas como radical)", "人 significa «persona»; como componente lateral suele escribirse 亻.", "你、他", "nǐ, tā", "tú; él", "3;6", "radical;caracter"],
  ["FC022", "palabra", "radicales", "女", "nǚ", "mujer / femenino (carácter y componente)", "Carácter y componente relacionados con la mujer o lo femenino.", "她、好", "tā, hǎo", "ella; bien", "6;10", "radical;familia"],
  ["FC023", "palabra", "radicales", "父", "fù", "padre (carácter formal y componente)", "Significa «padre», pero suele aparecer en palabras como 父亲 o 父母. Para «papá» se usa 爸爸.", "父亲／爸爸", "fùqin / bàba", "padre / papá", "6-7", "radical;familia"],
  ["FC024", "palabra", "radicales", "口", "kǒu", "boca", "Carácter y radical relacionados con la boca o el habla.", "吗", "ma", "partícula interrogativa", "10", "radical;caracter"],
  ["FC025", "palabra", "acciones", "有", "yǒu", "tener / haber", "Verbo básico que expresa que alguien tiene algo o que algo existe.", "我上午有课。", "Wǒ shàngwǔ yǒu kè.", "Tengo clase por la mañana.", "13", "verbo;posesion;existencia;basico"],
  ["FC026", "palabra", "radicales", "子", "zǐ", "hijo / niño (como carácter o componente)", "Aporta la idea de «hijo» o «niño». En el habla diaria son más comunes 儿子 y 孩子.", "好", "hǎo", "bien", "10", "caracter;familia"],
  ["FC027", "palabra", "caracteres", "汉字", "hànzì", "carácter chino", "Nombre general de los caracteres empleados para escribir chino.", "我学习汉字。", "Wǒ xuéxí hànzì.", "Estudio los caracteres chinos.", "1-3", "escritura;caracter;basico"],

  ["FC028", "palabra", "saludos", "好", "hǎo", "bien / bueno", "Adjetivo básico con sentido positivo.", "很好", "hěn hǎo", "muy bien", "4-5;10;13", "basico;saludo"],
  ["FC029", "frase", "saludos", "你好！", "Nǐ hǎo!", "¡Hola!", "Saludo básico dirigido a una persona.", "你好！", "Nǐ hǎo!", "¡Hola!", "5;9", "saludo;basico"],
  ["FC030", "palabra", "gramatica", "吗", "ma", "partícula interrogativa para preguntas de sí o no", "Se coloca al final de una oración afirmativa para convertirla en una pregunta cerrada.", "你是学生吗？", "Nǐ shì xuésheng ma?", "¿Eres estudiante?", "3-5;10", "particula;pregunta"],
  ["FC031", "frase", "saludos", "你好吗？", "Nǐ hǎo ma?", "¿Estás bien?", "Pregunta por el bienestar. Como saludo puede sonar de manual; 你最近怎么样？ es más natural.", "你好吗？我很好。", "Nǐ hǎo ma? Wǒ hěn hǎo.", "¿Estás bien? Estoy muy bien.", "3-5", "saludo;pregunta"],
  ["FC032", "palabra", "saludos", "怎么样", "zěnmeyàng", "cómo / qué tal", "Pregunta por el estado o la opinión sobre alguien o algo.", "您怎么样？", "Nín zěnmeyàng?", "¿Qué tal está usted?", "3-5;15", "pregunta;saludo"],
  ["FC033", "frase", "saludos", "你们怎么样？", "Nǐmen zěnmeyàng?", "¿Qué tal estáis? / ¿Cómo están ustedes?", "Pregunta por el estado de varias personas.", "你们怎么样？", "Nǐmen zěnmeyàng?", "¿Cómo estáis?", "3-5", "saludo;plural"],
  ["FC034", "palabra", "descripcion", "很", "hěn", "muy", "Va entre el sujeto y el adjetivo; ahí es casi obligatorio, así que su «muy» es más suave.", "我很好。", "Wǒ hěn hǎo.", "Estoy muy bien.", "3-5", "adverbio;grado"],
  ["FC035", "frase", "descripcion", "很好", "hěn hǎo", "muy bien", "Respuesta positiva al preguntar cómo está alguien.", "我很好。", "Wǒ hěn hǎo.", "Estoy muy bien.", "3-5", "estado;saludo"],
  ["FC036", "palabra", "gramatica", "不", "bù", "no", "Adverbio de negación que se coloca antes de un verbo o adjetivo.", "不好", "bù hǎo", "mal / no estar bien", "4", "negacion;basico"],
  ["FC037", "frase", "descripcion", "不好", "bù hǎo", "mal / no estar bien", "Valoración o estado negativo.", "我最近不太好。", "Wǒ zuìjìn bú tài hǎo.", "Últimamente no estoy muy bien.", "4-5", "estado;negacion"],
  ["FC038", "palabra", "descripcion", "一般", "yìbān", "normal / corriente / del montón", "Describe algo normal o poco destacable. También puede significar «por lo general».", "这家餐厅很一般。", "Zhè jiā cāntīng hěn yìbān.", "Este restaurante es del montón.", "4", "descripcion;valoracion"],
  ["FC039", "frase", "saludos", "您最近怎么样？", "Nín zuìjìn zěnmeyàng?", "¿Cómo está usted últimamente?", "Versión respetuosa de la pregunta por cómo le va a alguien últimamente.", "您最近怎么样？", "Nín zuìjìn zěnmeyàng?", "¿Cómo está usted últimamente?", "3-4", "saludo;formal"],
  ["FC040", "frase", "saludos", "我很好。", "Wǒ hěn hǎo.", "Estoy muy bien.", "Respuesta positiva sobre el propio estado.", "您最近怎么样？我很好。", "Nín zuìjìn zěnmeyàng? Wǒ hěn hǎo.", "¿Cómo está usted últimamente? Estoy muy bien.", "3-5", "respuesta;saludo"],
  ["FC041", "frase", "saludos", "你们好吗？", "Nǐmen hǎo ma?", "¿Estáis bien? / ¿Están bien ustedes?", "Pregunta cerrada dirigida a varias personas.", "你们好吗？我们还行。", "Nǐmen hǎo ma? Wǒmen hái xíng.", "¿Estáis bien? Estamos bastante bien.", "4;9", "pregunta;plural"],
  ["FC042", "frase", "saludos", "我们还行。", "Wǒmen hái xíng.", "Estamos bastante bien. / Vamos tirando.", "Respuesta coloquial y moderadamente positiva sobre el estado de un grupo.", "你们最近怎么样？我们还行。", "Nǐmen zuìjìn zěnmeyàng? Wǒmen hái xíng.", "¿Cómo estáis últimamente? Estamos bastante bien.", "4", "respuesta;plural"],
  ["FC043", "palabra", "gramatica", "呢", "ne", "¿y…? / partícula que retoma la pregunta", "Después de un tema, devuelve la misma pregunta: «¿y tú?», «¿y él?».", "你呢？", "Nǐ ne?", "¿Y tú?", "6;15", "particula;pregunta"],
  ["FC044", "frase", "saludos", "你呢？", "Nǐ ne?", "¿Y tú?", "Pregunta el mismo dato sobre la otra persona sin repetir toda la oración.", "我很好，你呢？", "Wǒ hěn hǎo, nǐ ne?", "Estoy muy bien, ¿y tú?", "6;15", "pregunta;conversacion"],
  ["FC045", "palabra", "basico", "大", "dà", "grande", "Adjetivo básico; forma parte de 大家.", "大家", "dàjiā", "todos / todo el mundo", "5-6;15", "adjetivo;caracter"],
  ["FC046", "palabra", "basico", "家", "jiā", "casa / familia / hogar", "Según el contexto, puede referirse al lugar donde se vive, al hogar o a la familia; también forma parte de 大家.", "我家", "wǒ jiā", "mi casa / mi familia", "6;15", "sustantivo;familia;basico"],
  ["FC047", "palabra", "pronombres", "大家", "dàjiā", "todos / todo el mundo", "Pronombre colectivo para un grupo de personas; no equivale a «todos» delante de cualquier sustantivo.", "大家好！", "Dàjiā hǎo!", "¡Hola a todos!", "6;9;15", "plural;saludo"],
  ["FC048", "palabra", "gramatica", "也", "yě", "también", "Adverbio que suele colocarse antes del verbo o predicado.", "我也很好。", "Wǒ yě hěn hǎo.", "Yo también estoy muy bien.", "6;15", "adverbio;basico"],

  ["FC049", "concepto", "puntuacion", "标点符号", "biāodiǎn fúhào", "¿Qué signos se usan para puntuar en chino?", "Se usan ， 、 。 ！ y ？, sin signos de apertura; 、 separa los elementos de una enumeración.", "你好！你好吗？", "Nǐ hǎo! Nǐ hǎo ma?", "¡Hola! ¿Estás bien?", "5", "puntuacion;escritura"],
  ["FC050", "concepto", "cultura", "送礼禁忌", "sònglǐ jìnjì", "¿Por qué conviene conocer las costumbres chinas al elegir un regalo?", "Algunos regalos se evitan por su sonido o sus asociaciones culturales; no son reglas universales.", "送礼", "sònglǐ", "hacer un regalo", "5", "cultura;regalos"],
  ["FC051", "concepto", "cultura", "钟／送钟", "zhōng / sòng zhōng", "¿Por qué algunas personas evitan regalar relojes?", "Porque 送钟 («regalar un reloj») suena igual que una expresión relacionada con la muerte.", "别送钟。", "Bié sòng zhōng.", "No regales un reloj.", "5", "cultura;regalos;homofono"],
  ["FC052", "concepto", "cultura", "伞／散", "sǎn / sàn", "¿Por qué algunas personas evitan regalar paraguas?", "Porque 伞 («paraguas») suena parecido a 散 («separarse»).", "送伞", "sòng sǎn", "regalar un paraguas", "5", "cultura;regalos;homofono"],
  ["FC053", "concepto", "cultura", "梨／离", "lí / lí", "¿Por qué algunas personas evitan regalar peras?", "Porque 梨, «pera», suena igual que 离, «separarse» o «alejarse».", "送梨", "sòng lí", "regalar una pera", "5", "cultura;regalos;homofono"],
  ["FC054", "concepto", "cultura", "鞋／邪", "xié / xié", "¿Por qué algunas personas evitan regalar zapatos?", "Porque 鞋 («zapatos») suena igual que 邪 («maligno»).", "送鞋", "sòng xié", "regalar zapatos", "5", "cultura;regalos;homofono"],
  ["FC055", "concepto", "cultura", "绿帽子", "lǜ màozi", "¿Por qué se considera inapropiado regalar un sombrero verde?", "Porque 戴绿帽子, «llevar un sombrero verde», significa que la pareja de un hombre le ha sido infiel.", "戴绿帽子", "dài lǜ màozi", "ser víctima de una infidelidad", "5", "cultura;regalos;expresion"],

  ["FC056", "palabra", "familia", "爸爸", "bàba", "papá / padre (forma habitual)", "Forma familiar y cotidiana de referirse al padre.", "我爸爸", "wǒ bàba", "mi padre", "7;9;11", "familia"],
  ["FC057", "palabra", "familia", "妈妈", "māma", "mamá / madre (forma habitual)", "Forma familiar y cotidiana de referirse a la madre.", "我妈妈", "wǒ māma", "mi madre", "7;9", "familia"],
  ["FC058", "palabra", "familia", "爷爷", "yéye", "abuelo paterno", "Padre del padre.", "我爷爷", "wǒ yéye", "mi abuelo paterno", "7;12", "familia"],
  ["FC059", "palabra", "familia", "奶奶", "nǎinai", "abuela paterna", "Madre del padre.", "我奶奶", "wǒ nǎinai", "mi abuela paterna", "7;12", "familia"],
  ["FC060", "palabra", "familia", "外公", "wàigōng", "abuelo materno", "Abuelo por parte de madre. 外 señala la rama materna; el término varía según la región.", "外公", "wàigōng", "abuelo materno", "7", "familia"],
  ["FC061", "palabra", "familia", "外婆", "wàipó", "abuela materna", "Abuela por parte de madre. 外 señala la rama materna; el término varía según la región.", "外婆", "wàipó", "abuela materna", "7", "familia"],
  ["FC062", "palabra", "gramatica", "的", "de", "de / partícula posesiva o atributiva", "Une el poseedor y lo poseído: A 的 B = «el B de A».", "我的妈妈", "wǒ de māma", "mi madre", "7;11-12", "particula;posesion"],
  ["FC063", "concepto", "gramatica", "亲属称谓前常省略“的”", "qīnshǔ chēngwèi qián cháng shěnglüè de", "¿Cuándo suele omitirse 的 ante un término de parentesco?", "Con familiares cercanos suele omitirse: 我妈妈 es más natural que 我的妈妈.", "我的妈妈 → 我妈妈", "wǒ de māma → wǒ māma", "mi madre", "7", "posesion;familia"],
  ["FC064", "frase", "familia", "我的妈妈", "wǒ de māma", "mi madre (forma posesiva explícita, con énfasis o contraste)", "Forma con 的, usada especialmente con contraste o énfasis; en una mención neutra suele decirse 我妈妈.", "这是我的妈妈。", "Zhè shì wǒ de māma.", "Esta es mi madre.", "7;9", "familia;posesion"],
  ["FC065", "frase", "familia", "我妈妈", "wǒ māma", "mi madre (forma familiar habitual, sin partícula)", "Forma habitual que omite 的 por tratarse de una relación cercana.", "我妈妈姓徐。", "Wǒ māma xìng Xú.", "Mi madre se apellida Xu.", "7;9", "familia;posesion"],
  ["FC066", "palabra", "paises", "中国", "Zhōngguó", "China", "Nombre del país.", "中国", "Zhōngguó", "China", "7", "pais"],
  ["FC067", "palabra", "paises", "日本", "Rìběn", "Japón", "Nombre del país.", "日本", "Rìběn", "Japón", "7", "pais"],
  ["FC068", "palabra", "paises", "韩国", "Hánguó", "Corea del Sur", "Nombre habitual de Corea del Sur en mandarín.", "韩国", "Hánguó", "Corea del Sur", "7", "pais"],

  ["FC069", "palabra", "nombres", "叫", "jiào", "llamarse / llamar", "Se usa para decir el nombre completo o el nombre por el que se conoce a alguien.", "我叫小明。", "Wǒ jiào Xiǎomíng.", "Me llamo Xiaoming.", "8-12", "verbo;presentacion"],
  ["FC070", "palabra", "nombres", "姓", "xìng", "apellidarse / apellido", "Como verbo, indica el apellido de una persona.", "他姓吴。", "Tā xìng Wú.", "Él se apellida Wu.", "8-14", "verbo;apellido"],
  ["FC071", "palabra", "nombres", "名字", "míngzi", "nombre", "Se refiere al nombre de una persona; según el contexto puede abarcar el nombre completo.", "你叫什么名字？", "Nǐ jiào shénme míngzi?", "¿Cómo te llamas?", "8-11", "sustantivo;presentacion"],
  ["FC072", "palabra", "basico", "是", "shì", "ser", "Verbo copulativo usado para identificar o clasificar; no suele conectar un sujeto con un adjetivo simple.", "我是José。", "Wǒ shì José.", "Soy José.", "8-9;14", "verbo;basico"],
  ["FC073", "concepto", "nombres", "姓＋名", "xìng + míng", "¿En qué orden van el apellido y el nombre en chino?", "El apellido (姓) suele escribirse antes del nombre de pila (名).", "张欣", "Zhāng Xīn", "Zhang es el apellido y Xin el nombre.", "10-11", "nombre;apellido"],
  ["FC074", "concepto", "nombres", "姓通常是一个汉字", "xìng tōngcháng shì yí ge hànzì", "¿Cuántos caracteres suele tener un apellido chino?", "La mayoría tiene un solo carácter, aunque también existen apellidos compuestos.", "吴、刘、孙", "Wú, Liú, Sūn", "Apellidos de un carácter.", "10-14", "apellido;caracter"],
  ["FC075", "concepto", "nombres", "名通常由一到两个汉字组成", "míng tōngcháng yóu yí dào liǎng ge hànzì zǔchéng", "¿Cuántos caracteres suele tener un nombre de pila chino?", "Suele tener uno o dos caracteres elegidos por su sonido y significado.", "欣／小明", "Xīn / Xiǎomíng", "Ejemplos de nombres de pila de uno y dos caracteres.", "10-12", "nombre;caracter"],
  ["FC076", "frase", "nombres", "我的名字叫Jan。", "Wǒ de míngzi jiào Jan.", "Me llamo Jan.", "Patrón 我的名字叫 + nombre; en la conversación cotidiana suele bastar con 我叫 + nombre.", "我的名字叫Jan。", "Wǒ de míngzi jiào Jan.", "Me llamo Jan.", "8", "presentacion;patron"],
  ["FC077", "frase", "nombres", "我叫小明。", "Wǒ jiào Xiǎomíng.", "Me llamo Xiaoming.", "Patrón 我叫 + nombre.", "我叫小明。", "Wǒ jiào Xiǎomíng.", "Me llamo Xiaoming.", "8", "presentacion;patron"],
  ["FC078", "frase", "nombres", "他姓吴。", "Tā xìng Wú.", "Él se apellida Wu.", "Patrón sujeto + 姓 + apellido.", "他姓吴。", "Tā xìng Wú.", "Él se apellida Wu.", "8", "apellido;patron"],
  ["FC079", "frase", "presentaciones", "大家好！我叫Dani。", "Dàjiā hǎo! Wǒ jiào Dani.", "¡Hola a todos! Me llamo Dani.", "Presentación breve y natural ante un grupo.", "大家好！我叫Dani。", "Dàjiā hǎo! Wǒ jiào Dani.", "¡Hola a todos! Me llamo Dani.", "9", "deberes;presentacion"],
  ["FC080", "frase", "presentaciones", "我姓García，叫Carla。", "Wǒ xìng García, jiào Carla.", "Me apellido García y me llamo Carla.", "Combina 姓 para el apellido y 叫 para el nombre.", "我姓García，叫Carla。", "Wǒ xìng García, jiào Carla.", "Me apellido García y me llamo Carla.", "9", "deberes;apellido;nombre"],
  ["FC081", "frase", "presentaciones", "大家好！你们最近怎么样？", "Dàjiā hǎo! Nǐmen zuìjìn zěnmeyàng?", "¡Hola a todos! ¿Cómo estáis últimamente?", "Saludo y pregunta natural a varias personas.", "大家好！你们最近怎么样？", "Dàjiā hǎo! Nǐmen zuìjìn zěnmeyàng?", "¡Hola a todos! ¿Cómo estáis últimamente?", "9", "deberes;saludo"],
  ["FC082", "frase", "presentaciones", "你好，我是José，她是Fátima。", "Nǐ hǎo, wǒ shì José, tā shì Fátima.", "Hola, soy José y ella es Fátima.", "Presenta al hablante y a otra persona.", "你好，我是José，她是Fátima。", "Nǐ hǎo, wǒ shì José, tā shì Fátima.", "Hola, soy José y ella es Fátima.", "9", "deberes;presentacion"],
  ["FC083", "frase", "presentaciones", "你好，我叫Manuel，我爸爸叫Pablo。", "Nǐ hǎo, wǒ jiào Manuel, wǒ bàba jiào Pablo.", "Hola, me llamo Manuel y mi padre se llama Pablo.", "Ejemplo natural de presentación personal y familiar.", "你好，我叫Manuel，我爸爸叫Pablo。", "Nǐ hǎo, wǒ jiào Manuel, wǒ bàba jiào Pablo.", "Hola, me llamo Manuel y mi padre se llama Pablo.", "9", "deberes;familia"],
  ["FC084", "frase", "presentaciones", "我妈妈姓徐，我姓刘。", "Wǒ māma xìng Xú, wǒ xìng Liú.", "Mi madre se apellida Xu y yo me apellido Liu.", "Ejemplo que contrasta dos apellidos familiares.", "我妈妈姓徐，我姓刘。", "Wǒ māma xìng Xú, wǒ xìng Liú.", "Mi madre se apellida Xu y yo me apellido Liu.", "9", "deberes;familia;apellido"],
  ["FC085", "palabra", "nombres", "陆", "lù / Lù", "tierra firme (en compuestos) / apellido Lu", "Significa «tierra firme» en algunos compuestos y también es el apellido Lù.", "陆", "Lù", "apellido Lu", "11", "caracter;apellido"],
  ["FC086", "frase", "presentaciones", "你好，我叫张欣。", "Nǐ hǎo, wǒ jiào Zhāng Xīn.", "Hola, me llamo Zhang Xin.", "Ejemplo de nombre chino con el apellido antes del nombre.", "你好，我叫张欣。", "Nǐ hǎo, wǒ jiào Zhāng Xīn.", "Hola, me llamo Zhang Xin.", "11", "presentacion;nombre"],
  ["FC087", "frase", "familia", "我爸爸姓刘。", "Wǒ bàba xìng Liú.", "Mi padre se apellida Liu.", "Patrón familiar natural sin 的 + 姓 + apellido.", "我爸爸姓刘。", "Wǒ bàba xìng Liú.", "Mi padre se apellida Liu.", "11", "familia;apellido"],

  ["FC088", "palabra", "preguntas", "什么", "shénme", "qué", "Interrogativo para «qué» o «cuál»; ocupa el lugar de la información desconocida.", "你叫什么名字？", "Nǐ jiào shénme míngzi?", "¿Cómo te llamas?", "11-12", "interrogativo;pregunta_abierta"],
  ["FC089", "palabra", "preguntas", "谁", "shuí / shéi", "quién", "Interrogativo para personas; ambas pronunciaciones son habituales.", "谁叫王泽？", "Shéi jiào Wáng Zé?", "¿Quién se llama Wang Ze?", "11-14", "interrogativo;pregunta_abierta"],
  ["FC090", "concepto", "preguntas", "疑问词原位", "yíwèncí yuánwèi", "¿Dónde se coloca el interrogativo en una pregunta abierta en chino?", "Ocupa la misma posición que tendría la información desconocida, sin cambiar el orden básico de la frase.", "我爸爸叫张华。→ 谁叫张华？", "Wǒ bàba jiào Zhāng Huá. → Shéi jiào Zhāng Huá?", "Mi padre se llama Zhang Hua. → ¿Quién se llama Zhang Hua?", "11", "gramatica;pregunta_abierta"],
  ["FC091", "frase", "preguntas", "我爸爸叫张华。", "Wǒ bàba jiào Zhāng Huá.", "Mi padre se llama Zhang Hua.", "Oración afirmativa que sirve como base para dos preguntas abiertas.", "我爸爸叫什么名字？", "Wǒ bàba jiào shénme míngzi?", "¿Cómo se llama mi padre?", "11", "familia;nombre"],
  ["FC092", "frase", "preguntas", "谁叫张华？", "Shéi jiào Zhāng Huá?", "¿Quién se llama Zhang Hua?", "谁 reemplaza a la persona desconocida que ocupa la posición de sujeto.", "我爸爸叫张华。", "Wǒ bàba jiào Zhāng Huá.", "Mi padre se llama Zhang Hua.", "11", "interrogativo;quien"],
  ["FC093", "frase", "preguntas", "我爸爸叫什么名字？", "Wǒ bàba jiào shénme míngzi?", "¿Cómo se llama mi padre?", "什么名字 sustituye el nombre desconocido después de 叫.", "我爸爸叫张华。", "Wǒ bàba jiào Zhāng Huá.", "Mi padre se llama Zhang Hua.", "11", "interrogativo;que"],
  ["FC094", "frase", "preguntas", "这是他的名字。", "Zhè shì tā de míngzi.", "Este es su nombre.", "Oración afirmativa con posesión y 名字.", "这是谁的名字？", "Zhè shì shéi de míngzi?", "¿De quién es este nombre?", "11", "posesion;nombre"],
  ["FC095", "frase", "preguntas", "这是谁的名字？", "Zhè shì shéi de míngzi?", "¿De quién es este nombre?", "谁的 significa «de quién» o «cuyo».", "这是他的名字。", "Zhè shì tā de míngzi.", "Este es su nombre.", "11", "interrogativo;posesion"],
  ["FC096", "frase", "preguntas", "我奶奶姓沈。", "Wǒ nǎinai xìng Shěn.", "Mi abuela paterna se apellida Shen.", "Afirmación usada como base de una pregunta con 什么.", "我奶奶姓什么？", "Wǒ nǎinai xìng shénme?", "¿Cómo se apellida mi abuela paterna?", "12", "familia;apellido"],
  ["FC097", "frase", "preguntas", "我奶奶姓什么？", "Wǒ nǎinai xìng shénme?", "¿Cómo se apellida mi abuela paterna?", "什么 sustituye el apellido desconocido.", "我奶奶姓沈。", "Wǒ nǎinai xìng Shěn.", "Mi abuela paterna se apellida Shen.", "12", "interrogativo;apellido"],
  ["FC098", "frase", "preguntas", "你爷爷叫王泽。", "Nǐ yéye jiào Wáng Zé.", "Tu abuelo paterno se llama Wang Ze.", "Afirmación usada como base de una pregunta con 谁.", "谁叫王泽？", "Shéi jiào Wáng Zé?", "¿Quién se llama Wang Ze?", "12", "familia;nombre"],
  ["FC099", "frase", "preguntas", "谁叫王泽？", "Shéi jiào Wáng Zé?", "¿Quién se llama Wang Ze?", "谁 reemplaza al sujeto desconocido.", "你爷爷叫王泽。", "Nǐ yéye jiào Wáng Zé.", "Tu abuelo paterno se llama Wang Ze.", "12", "interrogativo;quien"],
  ["FC100", "frase", "preguntas", "您叫什么名字？", "Nín jiào shénme míngzi?", "¿Cómo se llama usted?", "Pregunta respetuosa por el nombre mediante el tratamiento 您.", "我叫Dani。", "Wǒ jiào Dani.", "Me llamo Dani.", "12", "formal;nombre"],
  ["FC101", "frase", "preguntas", "谁叫王强？", "Shéi jiào Wáng Qiáng?", "¿Quién se llama Wang Qiang?", "Pregunta abierta por la persona que tiene ese nombre.", "我叫王强。", "Wǒ jiào Wáng Qiáng.", "Me llamo Wang Qiang.", "12", "interrogativo;nombre"],
  ["FC102", "frase", "preguntas", "我爷爷叫王强。", "Wǒ yéye jiào Wáng Qiáng.", "Mi abuelo paterno se llama Wang Qiang.", "Afirmación sobre el nombre del abuelo paterno.", "你爷爷叫什么名字？", "Nǐ yéye jiào shénme míngzi?", "¿Cómo se llama tu abuelo paterno?", "12", "familia;nombre"],

  ["FC103", "palabra", "tiempo", "上", "shàng", "arriba / encima / anterior", "Componente de 上午 y 早上.", "上午", "shàngwǔ", "por la mañana", "13", "direccion;caracter"],
  ["FC104", "palabra", "tiempo", "下", "xià", "abajo / debajo / siguiente", "Componente de 下午.", "下午", "xiàwǔ", "por la tarde", "13", "direccion;caracter"],
  ["FC105", "palabra", "tiempo", "午", "wǔ", "mediodía (carácter usado en compuestos)", "No suele usarse solo con el sentido cotidiano de «mediodía»; aparece en palabras como 上午, 中午 y 下午.", "中午", "zhōngwǔ", "al mediodía", "13", "tiempo;caracter"],
  ["FC106", "palabra", "tiempo", "早上", "zǎoshang", "por la mañana (desde temprano)", "La mañana desde temprano hasta antes del mediodía; no marca horas exactas.", "早上好！", "Zǎoshang hǎo!", "¡Buenos días!", "13-14", "tiempo;saludo"],
  ["FC107", "palabra", "tiempo", "上午", "shàngwǔ", "por la mañana (periodo anterior al mediodía)", "Periodo anterior al mediodía, útil al situar actividades u horarios.", "我上午有课。", "Wǒ shàngwǔ yǒu kè.", "Tengo clase por la mañana.", "13", "tiempo"],
  ["FC108", "palabra", "tiempo", "中午", "zhōngwǔ", "al mediodía", "Periodo alrededor del mediodía; no tiene límites horarios exactos.", "我们中午见。", "Wǒmen zhōngwǔ jiàn.", "Nos vemos al mediodía.", "13", "tiempo"],
  ["FC109", "palabra", "tiempo", "下午", "xiàwǔ", "por la tarde", "Periodo posterior al mediodía y anterior a la noche; no tiene límites horarios exactos.", "下午好！", "Xiàwǔ hǎo!", "¡Buenas tardes!", "13", "tiempo;saludo"],
  ["FC110", "palabra", "tiempo", "晚上", "wǎnshang", "por la noche", "Periodo desde el anochecer hasta antes de dormir; no tiene límites horarios exactos.", "晚上好！", "Wǎnshang hǎo!", "¡Buenas noches!", "13-14", "tiempo;saludo"],
  ["FC111", "palabra", "tiempo", "凌晨", "língchén", "de madrugada", "Periodo entre la medianoche y el amanecer; no tiene límites horarios exactos.", "凌晨", "língchén", "de madrugada", "13", "tiempo"],
  ["FC112", "concepto", "saludos", "时间段＋好", "shíjiānduàn + hǎo", "¿Qué saludos con 好 se forman con una parte del día?", "Los más habituales son 早上好, 下午好 y 晚上好. También puede usarse simplemente 你好.", "下午好！", "Xiàwǔ hǎo!", "¡Buenas tardes!", "13", "patron;saludo"],
  ["FC113", "frase", "saludos", "早上好！", "Zǎoshang hǎo!", "¡Buenos días! (saludo explícito de la mañana)", "Saludo explícito de la mañana.", "早上好，我是王芳。", "Zǎoshang hǎo, wǒ shì Wáng Fāng.", "Buenos días, soy Wang Fang.", "13-14", "saludo;manana"],
  ["FC114", "frase", "saludos", "下午好！", "Xiàwǔ hǎo!", "¡Buenas tardes! (saludo general de la tarde)", "Saludo explícito de la tarde.", "下午好！", "Xiàwǔ hǎo!", "¡Buenas tardes!", "13", "saludo;tarde"],
  ["FC115", "frase", "saludos", "早安！", "Zǎo'ān!", "¡Buenos días! (forma breve)", "Saludo breve y habitual en Taiwán o por escrito. En China continental suele preferirse 早上好.", "早安！", "Zǎo'ān!", "¡Buenos días!", "13-14", "saludo;manana"],
  ["FC116", "frase", "saludos", "午安！", "Wǔ'ān!", "¡Buenas tardes! (forma regional o formal)", "Saludo regional o formal del mediodía o la tarde; es poco habitual en China continental.", "午安！", "Wǔ'ān!", "¡Buenas tardes!", "13", "saludo;tarde"],
  ["FC117", "frase", "saludos", "晚安！", "Wǎn'ān!", "¡Buenas noches! (despedida)", "Se usa principalmente al despedirse por la noche o antes de dormir, no como saludo inicial general.", "晚安！", "Wǎn'ān!", "¡Buenas noches!", "13", "saludo;despedida"],
  ["FC118", "frase", "saludos", "再见！", "Zàijiàn!", "¡Adiós! / ¡Hasta luego!", "Despedida estándar.", "再见！", "Zàijiàn!", "¡Hasta luego!", "14", "despedida"],
  ["FC119", "frase", "saludos", "拜拜！", "Bàibài!", "¡Chao! / ¡Adiós!", "Despedida informal tomada del inglés «bye-bye».", "拜拜！", "Bàibài!", "¡Chao!", "14", "despedida;informal"],
  ["FC120", "frase", "presentaciones", "晚上好，您贵姓？", "Wǎnshang hǎo, nín guìxìng?", "Buenas noches (saludo). ¿Cuál es su apellido?", "Saludo nocturno seguido de la fórmula respetuosa 您贵姓 para preguntar el apellido.", "我姓孙。", "Wǒ xìng Sūn.", "Me apellido Sun.", "14", "dictado;formal;apellido"],
  ["FC121", "frase", "presentaciones", "我姓孙。", "Wǒ xìng Sūn.", "Me apellido Sun.", "Respuesta con el patrón 我姓 + apellido.", "您贵姓？", "Nín guìxìng?", "¿Cuál es su apellido?", "14", "dictado;apellido"],
  ["FC122", "frase", "presentaciones", "早上好，谁是王芳？", "Zǎoshang hǎo, shéi shì Wáng Fāng?", "Buenos días. ¿Quién es Wang Fang?", "Saludo matutino seguido de una pregunta de identificación.", "早上好，我是王芳。", "Zǎoshang hǎo, wǒ shì Wáng Fāng.", "Buenos días, soy Wang Fang.", "14", "dictado;identificacion"],
  ["FC123", "frase", "presentaciones", "早上好，我是王芳。", "Zǎoshang hǎo, wǒ shì Wáng Fāng.", "Buenos días, soy Wang Fang.", "Respuesta de identificación con 我是 + nombre.", "谁是王芳？", "Shéi shì Wáng Fāng?", "¿Quién es Wang Fang?", "14", "dictado;presentacion"],
  ["FC124", "palabra", "bebidas", "奶", "nǎi", "leche / lácteo (como componente)", "Significa «leche» y aparece en 奶茶. Para la leche de vaca se usa 牛奶.", "奶茶", "nǎichá", "té con leche", "14", "bebida;ingrediente"],
  ["FC125", "palabra", "bebidas", "茶", "chá", "té", "Sustantivo y componente de 奶茶 y 珍珠奶茶.", "奶茶", "nǎichá", "té con leche", "14", "bebida;ingrediente"],
  ["FC126", "palabra", "bebidas", "珍珠", "zhēnzhū", "perla", "En 珍珠奶茶 se refiere a las bolitas de tapioca, similares a perlas.", "珍珠奶茶", "zhēnzhū nǎichá", "té con leche y perlas de tapioca", "14", "bebida;ingrediente"],
  ["FC127", "palabra", "bebidas", "珍珠奶茶", "zhēnzhū nǎichá", "té de burbujas / té con leche y tapioca", "Literalmente «té con leche de perlas».", "我喜欢珍珠奶茶。", "Wǒ xǐhuan zhēnzhū nǎichá.", "Me gusta el té de burbujas.", "14", "bebida"],

  ["FC128", "concepto", "pronunciacion", "拼音", "pīnyīn", "¿Qué es el pinyin?", "Sistema que representa la pronunciación del mandarín con letras latinas y tonos.", "nǐ hǎo", "nǐ hǎo", "hola", "15", "pronunciacion;escritura"],
  ["FC129", "concepto", "pronunciacion", "声调", "shēngdiào", "¿Por qué son importantes los tonos en mandarín?", "Los tonos distinguen palabras. Hay cuatro tonos principales y uno neutro.", "mā / má / mǎ / mà / ma", "mā / má / mǎ / mà / ma", "Los cuatro tonos principales y el tono neutro, ilustrados con ma.", "15", "pronunciacion;tono"],
  ["FC130", "concepto", "pronunciacion", "声调符号标在元音上", "shēngdiào fúhào biāo zài yuányīn shàng", "¿Sobre qué tipo de letra se coloca la marca tonal en pinyin?", "Se coloca sobre una vocal; las consonantes nunca llevan marca tonal.", "nǐ", "nǐ", "La marca está sobre la vocal i.", "15", "pinyin;tono;regla"],
  ["FC131", "concepto", "pronunciacion", "标调优先顺序：a、o、e", "biāodiào yōuxiān shùnxù: a, o, e", "¿Qué vocal lleva la marca tonal si hay varias?", "Se priorizan a, o y e. En iu y ui, la marca va sobre la segunda vocal.", "hǎo", "hǎo", "En ao, la marca va sobre a.", "15", "pinyin;tono;regla"],
  ["FC132", "concepto", "pronunciacion", "iu／ui 标在后一个元音上", "iu / ui biāo zài hòu yí ge yuányīn shàng", "¿Qué vocal lleva la marca tonal en iu y ui?", "Se coloca sobre la segunda vocal: por ejemplo, liú y guǐ.", "留／鬼", "liú / guǐ", "quedarse / fantasma", "15", "pinyin;tono;regla"],
  ["FC133", "concepto", "pronunciacion", "每个音节最多一个声调符号", "měi ge yīnjié zuìduō yí ge shēngdiào fúhào", "¿Cuántas marcas tonales puede haber por sílaba?", "Solo puede haber una, aunque la sílaba tenga varias vocales.", "怎么样", "zěnmeyàng", "qué tal / cómo", "15", "pinyin;tono;regla"],
  ["FC134", "concepto", "pronunciacion", "j、q、x 后的 ü 省略两点；零声母时用 y", "j, q, x hòu de ü shěnglüè liǎng diǎn; líng shēngmǔ shí yòng y", "¿Cómo se escribe ü con j, q, x o sin consonante inicial?", "Con j, q o x pierde los puntos: ju, qu, xu. Sin consonante inicial se escribe con y: yu.", "女 → nǚ；去 → qù；雨 → yǔ", "nǚ; qù; yǔ", "mujer; ir; lluvia", "15", "pinyin;u_dieresis;regla"],

  ["FC135", "frase", "basico", "加油！", "Jiāyóu!", "¡Ánimo! / ¡Vamos!", "Se usa para animar o apoyar: «¡Ánimo!» o «¡Tú puedes!».", "大家加油！", "Dàjiā jiāyóu!", "¡Ánimo a todos!", "—", "animo;expresion;basico"],
  ["FC136", "palabra", "preguntas", "什么时候", "shénme shíhou", "cuándo", "Interrogativo para preguntar en qué momento ocurre algo; ocupa la posición de la expresión temporal.", "你什么时候洗澡？", "Nǐ shénme shíhou xǐzǎo?", "¿Cuándo te duchas?", "—", "interrogativo;tiempo;pregunta_abierta"],
  ["FC137", "palabra", "acciones", "跑步", "pǎobù", "correr / salir a correr", "Verbo habitual para hablar de correr como actividad o ejercicio; 跑 significa «correr» de forma más general.", "我每天早上跑步。", "Wǒ měitiān zǎoshang pǎobù.", "Corro todas las mañanas.", "—", "verbo;actividad;rutina"],
  ["FC138", "palabra", "acciones", "洗澡", "xǐzǎo", "ducharse / bañarse", "Expresión cotidiana para lavarse el cuerpo; según el contexto puede significar «ducharse» o «bañarse».", "我晚上洗澡。", "Wǒ wǎnshang xǐzǎo.", "Me ducho por la noche.", "—", "verbo;higiene;rutina"],
  ["FC139", "frase", "bebidas", "喝牛奶", "hē niúnǎi", "beber leche", "喝 significa «beber» y 牛奶 es la forma habitual de decir «leche».", "我每天早上喝牛奶。", "Wǒ měitiān zǎoshang hē niúnǎi.", "Bebo leche todas las mañanas.", "—", "bebida;verbo;rutina"],

  ["FC140", "palabra", "numeros", "零", "líng", "cero", "Número cero.", "零、一、二", "líng, yī, èr", "cero, uno, dos", "—", "numero;basico"],
  ["FC141", "palabra", "numeros", "一", "yī", "uno", "Número uno. Su tono cambia a menudo en el habla según la sílaba siguiente, pero su forma de diccionario es yī.", "零、一、二", "líng, yī, èr", "cero, uno, dos", "—", "numero;basico"],
  ["FC142", "palabra", "numeros", "二", "èr", "dos", "Es «dos». Para contar objetos suele usarse 两 (liǎng).", "一、二、三", "yī, èr, sān", "uno, dos, tres", "—", "numero;basico"],
  ["FC143", "palabra", "numeros", "三", "sān", "tres", "Número tres.", "二、三、四", "èr, sān, sì", "dos, tres, cuatro", "—", "numero;basico"],
  ["FC144", "palabra", "numeros", "四", "sì", "cuatro", "Número cuatro.", "三、四、五", "sān, sì, wǔ", "tres, cuatro, cinco", "—", "numero;basico"],
  ["FC145", "palabra", "numeros", "五", "wǔ", "cinco", "Número cinco.", "四、五、六", "sì, wǔ, liù", "cuatro, cinco, seis", "—", "numero;basico"],
  ["FC146", "palabra", "numeros", "六", "liù", "seis", "Número seis.", "五、六、七", "wǔ, liù, qī", "cinco, seis, siete", "—", "numero;basico"],
  ["FC147", "palabra", "numeros", "七", "qī", "siete", "Número siete.", "六、七、八", "liù, qī, bā", "seis, siete, ocho", "—", "numero;basico"],
  ["FC148", "palabra", "numeros", "八", "bā", "ocho", "Número ocho.", "七、八、九", "qī, bā, jiǔ", "siete, ocho, nueve", "—", "numero;basico"],
  ["FC149", "palabra", "numeros", "九", "jiǔ", "nueve", "Número nueve.", "八、九、十", "bā, jiǔ, shí", "ocho, nueve, diez", "—", "numero;basico"],
  ["FC150", "palabra", "numeros", "十", "shí", "diez", "Número diez. Del 11 al 19 se coloca 十 delante de la unidad.", "九、十、十一", "jiǔ, shí, shíyī", "nueve, diez, once", "—", "numero;basico"],
  ["FC151", "palabra", "numeros", "十一", "shíyī", "once", "Se forma con 十 + 一: diez más uno.", "十、十一、十二", "shí, shíyī, shí'èr", "diez, once, doce", "—", "numero;compuesto"],
  ["FC152", "palabra", "numeros", "十五", "shíwǔ", "quince", "Se forma con 十 + 五: diez más cinco.", "十四、十五、十六", "shísì, shíwǔ, shíliù", "catorce, quince, dieciséis", "—", "numero;compuesto"],
  ["FC153", "palabra", "numeros", "二十", "èrshí", "veinte", "Se forma con 二 + 十: dos decenas.", "十九、二十、二十一", "shíjiǔ, èrshí, èrshíyī", "diecinueve, veinte, veintiuno", "—", "numero;decena"],
  ["FC154", "palabra", "numeros", "二十一", "èrshíyī", "veintiuno", "Se forma con 二 + 十 + 一: dos decenas más uno.", "二十、二十一、二十二", "èrshí, èrshíyī, èrshí'èr", "veinte, veintiuno, veintidós", "—", "numero;compuesto"],
  ["FC155", "palabra", "numeros", "三十五", "sānshíwǔ", "treinta y cinco", "Se forma con 三 + 十 + 五: tres decenas más cinco.", "三十五", "sānshíwǔ", "treinta y cinco", "—", "numero;compuesto"],
  ["FC156", "palabra", "numeros", "四十八", "sìshíbā", "cuarenta y ocho", "Se forma con 四 + 十 + 八: cuatro decenas más ocho.", "四十八", "sìshíbā", "cuarenta y ocho", "—", "numero;compuesto"],
  ["FC157", "palabra", "numeros", "六十七", "liùshíqī", "sesenta y siete", "Se forma con 六 + 十 + 七: seis decenas más siete.", "六十七", "liùshíqī", "sesenta y siete", "—", "numero;compuesto"],
  ["FC158", "palabra", "numeros", "九十九", "jiǔshíjiǔ", "noventa y nueve", "Se forma con 九 + 十 + 九: nueve decenas más nueve.", "九十九", "jiǔshíjiǔ", "noventa y nueve", "—", "numero;compuesto"],

  ["FC159", "palabra", "gramatica", "和", "hé", "y (une nombres o grupos nominales)", "Une nombres o grupos nominales; no enlaza acciones completas.", "我喜欢奶茶和牛奶。", "Wǒ xǐhuan nǎichá hé niúnǎi.", "Me gustan el té con leche y la leche.", "—", "conjuncion;gramatica"],
  ["FC160", "palabra", "gramatica", "然后", "ránhòu", "y luego / después (enlaza acciones)", "Conector que presenta una acción posterior a otra. Sirve para ordenar acciones, no para unir dos sustantivos.", "我跑步，然后洗澡。", "Wǒ pǎobù, ránhòu xǐzǎo.", "Salgo a correr y después me ducho.", "—", "conector;secuencia;gramatica"],
  ["FC161", "palabra", "lugares", "咖啡厅", "kāfēitīng", "cafetería / café", "Local donde se sirve café y otras bebidas. También es frecuente 咖啡馆 (kāfēiguǎn).", "我们在咖啡厅喝茶。", "Wǒmen zài kāfēitīng hē chá.", "Tomamos té en la cafetería.", "—", "lugar;bebida"],
  ["FC162", "palabra", "lugares", "海滩", "hǎitān", "playa", "Zona de arena o piedras junto al mar.", "我们去海滩。", "Wǒmen qù hǎitān.", "Vamos a la playa.", "—", "lugar;ocio"],
  ["FC163", "palabra", "lugares", "餐厅", "cāntīng", "restaurante / comedor (término general)", "Término general para «restaurante»; según el contexto también puede significar «comedor».", "这家餐厅很一般。", "Zhè jiā cāntīng hěn yìbān.", "Este restaurante es del montón.", "—", "lugar;comida"],
  ["FC164", "palabra", "lugares", "饭店", "fàndiàn", "restaurante / hotel (según el contexto)", "Puede significar «restaurante» y, según la región o el nombre del establecimiento, también «hotel».", "我们去饭店吃饭。", "Wǒmen qù fàndiàn chīfàn.", "Vamos al restaurante a comer.", "—", "lugar;comida"],
  ["FC165", "palabra", "lugares", "饭馆", "fànguǎn", "restaurante / casa de comidas (coloquial)", "Forma cotidiana para un restaurante o una casa de comidas, normalmente más informal que 餐厅.", "这家饭馆很好。", "Zhè jiā fànguǎn hěn hǎo.", "Este restaurante está muy bien.", "—", "lugar;comida;coloquial"],
  ["FC166", "palabra", "acciones", "来", "lái", "venir", "Verbo de movimiento hacia el lugar donde está quien habla o hacia el punto de referencia de la conversación.", "你什么时候来？", "Nǐ shénme shíhou lái?", "¿Cuándo vienes?", "—", "verbo;movimiento"],
  ["FC167", "palabra", "acciones", "做", "zuò", "hacer", "Verbo general para hacer, preparar o realizar algo; el sentido concreto depende de su complemento.", "你做什么？", "Nǐ zuò shénme?", "¿Qué haces?", "—", "verbo;accion"],
  ["FC168", "palabra", "acciones", "睡觉", "shuìjiào", "dormir / irse a dormir", "Expresión habitual para la acción de dormir o acostarse para dormir.", "我晚上十一点睡觉。", "Wǒ wǎnshang shíyī diǎn shuìjiào.", "Me voy a dormir a las once de la noche.", "—", "verbo;rutina"],
  ["FC169", "palabra", "acciones", "工作", "gōngzuò", "trabajar / trabajo", "Puede funcionar como verbo, «trabajar», o como sustantivo, «trabajo».", "我爸爸在饭店工作。", "Wǒ bàba zài fàndiàn gōngzuò.", "Mi padre trabaja en un restaurante.", "—", "verbo;sustantivo;rutina"],
  ["FC170", "palabra", "paises", "西班牙", "Xībānyá", "España", "Nombre de España en mandarín.", "我来自西班牙。", "Wǒ láizì Xībānyá.", "Soy de España.", "—", "pais;nombre_propio"],
  ["FC171", "palabra", "paises", "法国", "Fǎguó", "Francia", "Nombre de Francia en mandarín.", "她来自法国。", "Tā láizì Fǎguó.", "Ella es de Francia.", "—", "pais;nombre_propio"],

  ["FC172", "palabra", "acciones", "去", "qù", "ir", "Verbo de movimiento que indica desplazarse hacia un lugar distinto del punto de referencia.", "我们下午去中国。", "Wǒmen xiàwǔ qù Zhōngguó.", "Vamos a China por la tarde.", "—", "verbo;movimiento"],
  ["FC173", "palabra", "acciones", "回", "huí", "volver / regresar", "Indica volver al lugar de donde se viene, como casa: se dice 回家, no 去家.", "我晚上回家。", "Wǒ wǎnshang huí jiā.", "Vuelvo a casa por la noche.", "—", "verbo;movimiento"],
  ["FC174", "palabra", "lugares", "奶茶店", "nǎichádiàn", "tienda de té con leche", "Establecimiento especializado en té con leche y bebidas similares.", "我们去奶茶店。", "Wǒmen qù nǎichádiàn.", "Vamos a una tienda de té con leche.", "—", "lugar;bebida"],
  ["FC175", "palabra", "lugares", "商店", "shāngdiàn", "tienda / comercio", "Término general para un establecimiento donde se venden productos.", "这家商店很好。", "Zhè jiā shāngdiàn hěn hǎo.", "Esta tienda está muy bien.", "—", "lugar;compras"],
  ["FC176", "palabra", "lugares", "巴塞罗那", "Bāsàiluónà", "Barcelona", "Nombre de la ciudad de Barcelona en mandarín.", "我住在巴塞罗那。", "Wǒ zhù zài Bāsàiluónà.", "Vivo en Barcelona.", "—", "ciudad;nombre_propio"],
  ["FC177", "palabra", "preguntas", "哪里／哪儿", "nǎlǐ / nǎr", "dónde", "Dos formas equivalentes; 哪儿 es más habitual en el norte de China.", "你去哪儿？", "Nǐ qù nǎr?", "¿Adónde vas?", "—", "interrogativo;lugar"],
  ["FC178", "frase", "rutina", "我晚上回家。", "Wǒ wǎnshang huí jiā.", "Vuelvo a casa por la noche.", "回家 significa «volver a casa»; no se dice 回我的家 en este contexto neutro.", "我晚上回家。", "Wǒ wǎnshang huí jiā.", "Vuelvo a casa por la noche.", "—", "movimiento;casa;tiempo"],
  ["FC179", "frase", "preguntas", "你好，他们什么时候来咖啡厅？", "Nǐ hǎo, tāmen shénme shíhou lái kāfēitīng?", "Hola, ¿cuándo vienen ellos a la cafetería?", "来 presenta el movimiento hacia la cafetería como punto de referencia.", "他们什么时候来咖啡厅？", "Tāmen shénme shíhou lái kāfēitīng?", "¿Cuándo vienen ellos a la cafetería?", "—", "pregunta;movimiento;lugar"],
  ["FC180", "frase", "rutina", "她中午去餐厅，下午回家。", "Tā zhōngwǔ qù cāntīng, xiàwǔ huí jiā.", "Ella va al restaurante al mediodía y vuelve a casa por la tarde.", "Contrasta 去 hacia un destino con 回 para regresar a casa.", "她中午去餐厅，下午回家。", "Tā zhōngwǔ qù cāntīng, xiàwǔ huí jiā.", "Ella va al restaurante al mediodía y vuelve a casa por la tarde.", "—", "movimiento;rutina;tiempo"],
  ["FC181", "frase", "movimiento", "我们下午去中国。", "Wǒmen xiàwǔ qù Zhōngguó.", "Vamos a China por la tarde.", "El momento suele colocarse entre el sujeto y el verbo.", "我们下午去中国。", "Wǒmen xiàwǔ qù Zhōngguó.", "Vamos a China por la tarde.", "—", "movimiento;tiempo;pais"],
  ["FC182", "frase", "movimiento", "他中午来餐厅。", "Tā zhōngwǔ lái cāntīng.", "Él viene al restaurante al mediodía.", "来 presenta el restaurante como el punto hacia el que se mueve la persona.", "他中午来餐厅。", "Tā zhōngwǔ lái cāntīng.", "Él viene al restaurante al mediodía.", "—", "movimiento;tiempo;lugar"],
  ["FC183", "frase", "movimiento", "他和爸爸中午去咖啡厅。", "Tā hé bàba zhōngwǔ qù kāfēitīng.", "Él y su padre van a la cafetería al mediodía.", "和 une los dos sujetos; 中午 aparece antes del verbo 去.", "他和爸爸中午去咖啡厅。", "Tā hé bàba zhōngwǔ qù kāfēitīng.", "Él y su padre van a la cafetería al mediodía.", "—", "movimiento;familia;lugar"],

  ["FC184", "palabra", "acciones", "吃", "chī", "comer", "Verbo general para ingerir alimentos; puede llevar el alimento como objeto.", "你吃什么？", "Nǐ chī shénme?", "¿Qué comes?", "—", "verbo;comida"],
  ["FC185", "palabra", "acciones", "吃饭", "chīfàn", "comer / tomar una comida", "Expresión general para hacer una comida; 饭 no señala aquí un plato concreto.", "你什么时候吃饭？", "Nǐ shénme shíhou chīfàn?", "¿Cuándo comes?", "—", "verbo;comida;rutina"],
  ["FC186", "palabra", "bebidas", "水", "shuǐ", "agua", "Bebida básica y término general para el agua.", "我喝水。", "Wǒ hē shuǐ.", "Bebo agua.", "—", "bebida;basico"],
  ["FC187", "palabra", "bebidas", "橙汁", "chéngzhī", "zumo de naranja", "Bebida hecha con naranjas; 橙 significa «naranja» y 汁, «zumo».", "我喝橙汁。", "Wǒ hē chéngzhī.", "Bebo zumo de naranja.", "—", "bebida;fruta"],
  ["FC188", "palabra", "bebidas", "啤酒", "píjiǔ", "cerveza", "Bebida alcohólica cuyo nombre contiene 酒, «bebida alcohólica».", "一瓶啤酒", "yì píng píjiǔ", "una botella de cerveza", "—", "bebida;alcohol"],
  ["FC189", "palabra", "clasificadores", "瓶", "píng", "botella / clasificador para botellas", "Como clasificador se coloca entre el número y una bebida en botella.", "一瓶啤酒", "yì píng píjiǔ", "una botella de cerveza", "—", "clasificador;recipiente"],
  ["FC190", "palabra", "acciones", "想要", "xiǎngyào", "querer / desear", "Expresa que se desea obtener algo o hacer algo.", "我想要一瓶啤酒。", "Wǒ xiǎngyào yì píng píjiǔ.", "Quiero una botella de cerveza.", "—", "verbo;deseo"],
  ["FC191", "frase", "bebidas", "我想要一瓶啤酒。", "Wǒ xiǎngyào yì píng píjiǔ.", "Quiero una botella de cerveza.", "Patrón 想要 + número + clasificador + sustantivo.", "我想要一瓶啤酒。", "Wǒ xiǎngyào yì píng píjiǔ.", "Quiero una botella de cerveza.", "—", "bebida;clasificador;deseo"],
  ["FC192", "frase", "preguntas", "你吃什么？", "Nǐ chī shénme?", "¿Qué comes? / ¿Qué vas a comer?", "什么 ocupa en la oración el lugar del alimento por el que se pregunta.", "你吃什么？", "Nǐ chī shénme?", "¿Qué comes?", "—", "pregunta;comida"],
  ["FC193", "frase", "preguntas", "你什么时候吃饭？", "Nǐ shénme shíhou chīfàn?", "¿Cuándo comes?", "什么时候 se coloca antes del verbo para preguntar por el momento.", "你什么时候吃饭？", "Nǐ shénme shíhou chīfàn?", "¿Cuándo comes?", "—", "pregunta;comida;tiempo"],
  ["FC194", "palabra", "comida", "米饭", "mǐfàn", "arroz cocido", "Arroz ya cocinado; para el grano de arroz sin cocinar se usa 大米.", "我吃米饭。", "Wǒ chī mǐfàn.", "Como arroz.", "—", "comida;arroz"],
  ["FC195", "palabra", "comida", "面条", "miàntiáo", "fideos", "Término general para fideos o tallarines.", "我吃面条。", "Wǒ chī miàntiáo.", "Como fideos.", "—", "comida;fideos"],
  ["FC196", "palabra", "comida", "面包", "miànbāo", "pan", "Producto horneado elaborado con harina.", "我吃面包。", "Wǒ chī miànbāo.", "Como pan.", "—", "comida;pan"],
  ["FC197", "palabra", "comida", "披萨", "pīsà", "pizza", "Transcripción habitual de «pizza» en mandarín.", "我想吃披萨。", "Wǒ xiǎng chī pīsà.", "Quiero comer pizza.", "—", "comida;prestamo"],
  ["FC198", "palabra", "comida", "汉堡／汉堡包", "hànbǎo / hànbǎobāo", "hamburguesa", "汉堡 y 汉堡包 son formas habituales para referirse a una hamburguesa.", "我想吃汉堡。", "Wǒ xiǎng chī hànbǎo.", "Quiero comer una hamburguesa.", "—", "comida;prestamo"],
  ["FC199", "palabra", "comida", "中国菜", "Zhōngguó cài", "comida china / cocina china", "菜 puede significar «plato» o «cocina»; aquí indica la cocina de China.", "我喜欢中国菜。", "Wǒ xǐhuan Zhōngguó cài.", "Me gusta la comida china.", "—", "comida;pais"],
  ["FC200", "palabra", "comida", "包子", "bāozi", "bollo chino relleno y cocido al vapor", "Masa rellena que normalmente se cocina al vapor.", "我吃包子。", "Wǒ chī bāozi.", "Como un bollo relleno al vapor.", "—", "comida;masa"],
  ["FC201", "palabra", "comida", "饺子", "jiǎozi", "empanadilla china", "Pieza de masa rellena que puede cocerse, hacerse al vapor o freírse.", "我喜欢吃饺子。", "Wǒ xǐhuan chī jiǎozi.", "Me gusta comer empanadillas chinas.", "—", "comida;masa"],
  ["FC202", "palabra", "comida", "薯条", "shǔtiáo", "patatas fritas", "Tiras de patata frita; 薯 se refiere a tubérculos y 条 describe la forma alargada.", "我想吃薯条。", "Wǒ xiǎng chī shǔtiáo.", "Quiero comer patatas fritas.", "—", "comida;patata"],
  ["FC203", "palabra", "comida", "拉面", "lāmiàn", "fideos chinos estirados a mano", "En mandarín se refiere a fideos hechos estirando la masa; el ramen japonés es 日式拉面.", "我想吃拉面。", "Wǒ xiǎng chī lāmiàn.", "Quiero comer fideos chinos estirados a mano.", "—", "comida;fideos"],
  ["FC204", "palabra", "personas", "帅哥", "shuàigē", "chico guapo", "Forma coloquial de referirse a un hombre joven y atractivo; también puede usarse para llamar a alguien.", "他是帅哥。", "Tā shì shuàigē.", "Él es un chico guapo.", "—", "persona;coloquial"],
  ["FC205", "palabra", "personas", "美女", "měinǚ", "chica guapa / mujer hermosa", "Forma coloquial de referirse a una mujer atractiva; también puede usarse para llamar a alguien.", "她是美女。", "Tā shì měinǚ.", "Ella es una mujer hermosa.", "—", "persona;coloquial"],
  ["FC206", "palabra", "personas", "朋友", "péngyou", "amigo / amiga", "Persona con la que se mantiene una relación de amistad.", "下午我和朋友去吃中国菜。", "Xiàwǔ wǒ hé péngyou qù chī Zhōngguó cài.", "Por la tarde voy con un amigo / una amiga a comer comida china.", "—", "persona;amistad"],
  ["FC207", "palabra", "personas", "男朋友", "nánpéngyou", "novio", "Pareja masculina en una relación sentimental.", "她中午和男朋友来西班牙。", "Tā zhōngwǔ hé nánpéngyou lái Xībānyá.", "Ella viene a España al mediodía con su novio.", "—", "persona;pareja"],
  ["FC208", "palabra", "personas", "女朋友", "nǚpéngyou", "novia", "Pareja femenina en una relación sentimental.", "她是我女朋友。", "Tā shì wǒ nǚpéngyou.", "Ella es mi novia.", "—", "persona;pareja"],
  ["FC209", "palabra", "acciones", "喜欢", "xǐhuan", "gustar", "Expresa agrado por algo o alguien; con personas puede indicar atracción («me gustas»). «Querer» es 爱.", "我喜欢中国菜。", "Wǒ xǐhuan Zhōngguó cài.", "Me gusta la comida china.", "—", "verbo;preferencia;afecto"],
  ["FC210", "frase", "preguntas", "真的吗？", "Zhēn de ma?", "¿En serio?", "真的 pregunta si algo es cierto y 吗 convierte la expresión en una pregunta de sí o no.", "真的吗？", "Zhēn de ma?", "¿En serio?", "—", "pregunta;confirmacion;conversacion"],
  ["FC211", "concepto", "fechas", "一月、二月、十二月", "yī yuè, èr yuè, shí'èr yuè", "¿Cómo se forman los nombres de los meses en mandarín?", "Número del 1 al 12 + 月. Para febrero se usa 二月, no 两月.", "一月、二月、十二月", "yī yuè, èr yuè, shí'èr yuè", "enero, febrero, diciembre", "—", "fecha;calendario"],
  ["FC212", "palabra", "fechas", "一月", "yī yuè", "enero", "Nombre de un mes: número + 月.", "一月", "yī yuè", "enero", "—", "fecha;calendario"],
  ["FC213", "palabra", "fechas", "二月", "èr yuè", "febrero", "Nombre de un mes: número + 月.", "二月", "èr yuè", "febrero", "—", "fecha;calendario"],
  ["FC214", "palabra", "fechas", "十二月", "shí'èr yuè", "diciembre", "Nombre de un mes: número + 月.", "十二月", "shí'èr yuè", "diciembre", "—", "fecha;calendario"],
  ["FC215", "concepto", "fechas", "星期一、星期六、星期天", "xīngqīyī, xīngqīliù, xīngqītiān", "¿Cómo se forman los días de la semana con 星期?", "De lunes a sábado: 星期 + 一, 二, 三, 四, 五 o 六. Domingo: 星期天 o 星期日, no 星期七.", "星期二、星期三、星期四、星期五", "xīngqī'èr, xīngqīsān, xīngqīsì, xīngqīwǔ", "martes, miércoles, jueves, viernes", "—", "fecha;calendario"],
  ["FC216", "palabra", "fechas", "星期一", "xīngqīyī", "lunes", "Día de la semana formado con 星期 y un número.", "星期一", "xīngqīyī", "lunes", "—", "fecha;calendario"],
  ["FC217", "palabra", "fechas", "星期六", "xīngqīliù", "sábado", "Día de la semana formado con 星期 y un número.", "星期六", "xīngqīliù", "sábado", "—", "fecha;calendario"],
  ["FC218", "palabra", "fechas", "星期天／星期日", "xīngqītiān / xīngqīrì", "domingo", "Día de la semana. Para el domingo se usan 星期天 y 星期日.", "星期天／星期日", "xīngqītiān / xīngqīrì", "domingo", "—", "fecha;calendario"],
  ["FC219", "concepto", "fechas", "五月十号／五月十日", "wǔ yuè shí hào / wǔ yuè shí rì", "¿Cómo se indica el día del mes al decir una fecha?", "Número del día + 号 al hablar; 日 es habitual en fechas escritas o formales. El mes va antes del día.", "五月十号／五月十日", "wǔ yuè shí hào / wǔ yuè shí rì", "10 de mayo", "—", "fecha;calendario"],
  ["FC220", "concepto", "fechas", "二零二六年五月十号", "èr líng èr liù nián wǔ yuè shí hào", "¿En qué orden se dice una fecha completa en mandarín?", "Año + 年, mes + 月 y día + 号 o 日. El orden es año, mes, día.", "二零二六年五月十号", "èr líng èr liù nián wǔ yuè shí hào", "10 de mayo de 2026", "—", "fecha;calendario"],
  ["FC221", "concepto", "fechas", "二零二六年", "èr líng èr liù nián", "¿Cómo se lee el número de un año en mandarín?", "Se leen sus cifras una a una y se añade 年. El cero se lee 零: 2026 es 二零二六年.", "一九九八年", "yī jiǔ jiǔ bā nián", "1998", "—", "fecha;calendario"],
  ["FC222", "frase", "fechas", "二零二六年", "èr líng èr liù nián", "el año 2026", "Las cifras del año se leen por separado; 年 significa «año».", "二零二六年", "èr líng èr liù nián", "el año 2026", "—", "fecha;calendario"],
  ["FC223", "frase", "fechas", "今天几月几号？", "Jīntiān jǐ yuè jǐ hào?", "¿Qué fecha es hoy?", "几月 pregunta por el mes y 几号 por el día del mes.", "今天几月几号？", "Jīntiān jǐ yuè jǐ hào?", "¿Qué fecha es hoy?", "—", "fecha;calendario"],
  ["FC224", "frase", "fechas", "今天五月十号。", "Jīntiān wǔ yuè shí hào.", "Hoy es 10 de mayo.", "Para decir la fecha puede omitirse 是 entre 今天 y la fecha.", "今天五月十号。", "Jīntiān wǔ yuè shí hào.", "Hoy es 10 de mayo.", "—", "fecha;calendario"],
  ["FC225", "frase", "fechas", "今天星期几？", "Jīntiān xīngqī jǐ?", "¿Qué día de la semana es hoy?", "星期几 pregunta por el día de la semana, no por el día del mes.", "今天星期一。", "Jīntiān xīngqīyī.", "Hoy es lunes.", "—", "fecha;calendario"],
  ["FC226", "palabra", "fechas", "生日", "shēngrì", "cumpleaños", "Día en que se celebra el nacimiento de una persona.", "今天是我的生日。", "Jīntiān shì wǒ de shēngrì.", "Hoy es mi cumpleaños.", "—", "fecha;calendario"],
  ["FC227", "frase", "fechas", "你的生日是几月几号？", "Nǐ de shēngrì shì jǐ yuè jǐ hào?", "¿Qué día y mes es tu cumpleaños?", "Se pregunta por el mes y el día del cumpleaños, sin pedir el año de nacimiento.", "你的生日是几月几号？", "Nǐ de shēngrì shì jǐ yuè jǐ hào?", "¿Qué día y mes es tu cumpleaños?", "—", "fecha;calendario"],
  ["FC228", "frase", "fechas", "我的生日是六月二十号。", "Wǒ de shēngrì shì liù yuè èrshí hào.", "Mi cumpleaños es el 20 de junio.", "Se dice primero el mes y después el día.", "我的生日是六月二十号。", "Wǒ de shēngrì shì liù yuè èrshí hào.", "Mi cumpleaños es el 20 de junio.", "—", "fecha;calendario"],
  ["FC229", "frase", "fechas", "生日快乐！", "Shēngrì kuàilè!", "¡Feliz cumpleaños!", "Felicitación habitual de cumpleaños. 快乐 significa «feliz».", "生日快乐！", "Shēngrì kuàilè!", "¡Feliz cumpleaños!", "—", "fecha;calendario"],
  ["FC230", "palabra", "fechas", "今天", "jīntiān", "hoy", "Referencia temporal relativa al momento en que se habla.", "今天星期一。", "Jīntiān xīngqīyī.", "Hoy es lunes.", "—", "fecha;calendario"],
  ["FC231", "palabra", "fechas", "明天", "míngtiān", "mañana", "Referencia temporal relativa al momento en que se habla.", "明天星期二。", "Míngtiān xīngqī'èr.", "Mañana es martes.", "—", "fecha;calendario"],
  ["FC232", "palabra", "fechas", "昨天", "zuótiān", "ayer", "Referencia temporal relativa al momento en que se habla.", "昨天星期天。", "Zuótiān xīngqītiān.", "Ayer fue domingo.", "—", "fecha;calendario"],
  ["FC233", "palabra", "fechas", "今年", "jīnnián", "este año", "Referencia temporal relativa al momento en que se habla.", "今年是二零二六年。", "Jīnnián shì èr líng èr liù nián.", "Este año es 2026.", "—", "fecha;calendario"],
  ["FC234", "palabra", "fechas", "明年", "míngnián", "el año que viene", "Referencia temporal relativa al momento en que se habla.", "明年是二零二七年。", "Míngnián shì èr líng èr qī nián.", "El año que viene es 2027.", "—", "fecha;calendario"],
  ["FC235", "palabra", "fechas", "去年", "qùnián", "el año pasado", "Referencia temporal relativa al momento en que se habla.", "去年是二零二五年。", "Qùnián shì èr líng èr wǔ nián.", "El año pasado fue 2025.", "—", "fecha;calendario"],

  ["FC236", "palabra", "personas", "小朋友", "xiǎopéngyou", "niño / niña", "Forma afectuosa de referirse a un niño o una niña; no indica el sexo.", "小朋友，你好！", "Xiǎopéngyou, nǐ hǎo!", "¡Hola, peque!", "—", "persona;infancia"],
  ["FC237", "palabra", "familia", "哥哥", "gēge", "hermano mayor", "Hermano de más edad que la persona de referencia.", "我哥哥", "wǒ gēge", "mi hermano mayor", "—", "familia;hermanos"],
  ["FC238", "palabra", "familia", "弟弟", "dìdi", "hermano menor", "Hermano de menos edad que la persona de referencia.", "我弟弟", "wǒ dìdi", "mi hermano menor", "—", "familia;hermanos"],
  ["FC239", "palabra", "familia", "姐姐", "jiějie", "hermana mayor", "Hermana de más edad que la persona de referencia.", "我姐姐", "wǒ jiějie", "mi hermana mayor", "—", "familia;hermanos"],
  ["FC240", "palabra", "familia", "妹妹", "mèimei", "hermana menor", "Hermana de menos edad que la persona de referencia.", "我妹妹", "wǒ mèimei", "mi hermana menor", "—", "familia;hermanos"],
  ["FC241", "palabra", "acciones", "住", "zhù", "vivir / residir", "Expresa dónde se vive; 住在 + lugar es una forma habitual.", "我住在巴塞罗那。", "Wǒ zhù zài Bāsàiluónà.", "Vivo en Barcelona.", "—", "verbo;residencia;lugar"],
  ["FC242", "frase", "lugares", "我住在巴塞罗那。", "Wǒ zhù zài Bāsàiluónà.", "Vivo en Barcelona.", "我 + 住在 + lugar expresa dónde vivo.", "我住在巴塞罗那。", "Wǒ zhù zài Bāsàiluónà.", "Vivo en Barcelona.", "—", "residencia;lugar;ciudad"],
  ["FC243", "frase", "movimiento", "我去看朋友。", "Wǒ qù kàn péngyou.", "Voy a visitar a mis amigos.", "去 + 看朋友 significa ir a visitar amigos; 看 aquí significa «visitar».", "我去看朋友。", "Wǒ qù kàn péngyou.", "Voy a visitar a mis amigos.", "—", "movimiento;amistad;visita"],
  ["FC244", "frase", "acciones", "看电视", "kàn diànshì", "ver la televisión", "看 significa «ver» y 电视 significa «televisión».", "我晚上看电视。", "Wǒ wǎnshang kàn diànshì.", "Veo la televisión por la noche.", "—", "verbo;rutina;ocio"],
  ["FC245", "frase", "acciones", "看电影", "kàn diànyǐng", "ver una película", "看 significa «ver» y 电影 significa «película».", "我和朋友看电影。", "Wǒ hé péngyou kàn diànyǐng.", "Veo una película con mis amigos.", "—", "verbo;ocio;pelicula"],
  ["FC246", "frase", "acciones", "看书", "kàn shū", "leer un libro", "看书 es una expresión habitual para leer libros; 书 significa «libro».", "我晚上看书。", "Wǒ wǎnshang kàn shū.", "Leo un libro por la noche.", "—", "verbo;rutina;lectura"],
];

// Exact visible forms that should use the proper-name colour. Keeping this
// annotation separate from the study text preserves search and card identity.
const properNamesById = new Map([
  ["FC004", "吴;Wú;Wu"],
  ["FC005", "Fátima"],
  ["FC065", "徐;Xú;Xu"],
  ["FC066", "中国;Zhōngguó;China"],
  ["FC067", "日本;Rìběn;Japón;Japan"],
  ["FC068", "韩国;Hánguó;Corea del Sur;South Korea"],
  ["FC069", "小明;Xiǎomíng;Xiaoming"],
  ["FC070", "吴;Wú;Wu"],
  ["FC072", "José"],
  ["FC073", "张欣;张;欣;Zhāng Xīn;Zhāng;Xīn;Zhang Xin;Zhang;Xin"],
  ["FC074", "吴;刘;孙;Wú;Liú;Sūn"],
  ["FC075", "欣;小明;Xīn;Xiǎomíng"],
  ["FC076", "Jan"],
  ["FC077", "小明;Xiǎomíng;Xiaoming"],
  ["FC078", "吴;Wú;Wu"],
  ["FC079", "Dani"],
  ["FC080", "García;Carla"],
  ["FC082", "José;Fátima"],
  ["FC083", "Manuel;Pablo"],
  ["FC084", "徐;刘;Xú;Liú;Xu;Liu"],
  ["FC085", "陆;Lù;Lu"],
  ["FC086", "张欣;Zhāng Xīn;Zhang Xin"],
  ["FC087", "刘;Liú;Liu"],
  ["FC089", "王泽;Wáng Zé;Wang Ze"],
  ["FC090", "张华;Zhāng Huá;Zhang Hua"],
  ["FC091", "张华;Zhāng Huá;Zhang Hua"],
  ["FC092", "张华;Zhāng Huá;Zhang Hua"],
  ["FC093", "张华;Zhāng Huá;Zhang Hua"],
  ["FC096", "沈;Shěn;Shen"],
  ["FC097", "沈;Shěn;Shen"],
  ["FC098", "王泽;Wáng Zé;Wang Ze"],
  ["FC099", "王泽;Wáng Zé;Wang Ze"],
  ["FC100", "Dani"],
  ["FC101", "王强;Wáng Qiáng;Wang Qiang"],
  ["FC102", "王强;Wáng Qiáng;Wang Qiang"],
  ["FC113", "王芳;Wáng Fāng;Wang Fang"],
  ["FC115", "Taiwán;Taiwan;China"],
  ["FC116", "China"],
  ["FC120", "孙;Sūn;Sun"],
  ["FC121", "孙;Sūn;Sun"],
  ["FC122", "王芳;Wáng Fāng;Wang Fang"],
  ["FC123", "王芳;Wáng Fāng;Wang Fang"],
  ["FC170", "西班牙;Xībānyá;España;Spain"],
  ["FC171", "法国;Fǎguó;Francia;France"],
  ["FC172", "中国;Zhōngguó;China"],
  ["FC176", "巴塞罗那;Bāsàiluónà;Barcelona"],
  ["FC177", "China"],
  ["FC181", "中国;Zhōngguó;China"],
  ["FC199", "中国;Zhōngguó;China"],
  ["FC206", "中国;Zhōngguó;China"],
  ["FC207", "西班牙;Xībānyá;España;Spain"],
  ["FC209", "中国;Zhōngguó;China"],
  ["FC241", "巴塞罗那;Bāsàiluónà;Barcelona"],
  ["FC242", "巴塞罗那;Bāsàiluónà;Barcelona"],
]);

const header = [
  "id",
  "tipo",
  "tema",
  "hanzi",
  "pinyin",
  "espanol",
  "explicacion",
  "ejemplo_hanzi",
  "ejemplo_pinyin",
  "ejemplo_espanol",
  "pagina",
  "etiquetas",
  "ingles",
  "explicacion_ingles",
  "ejemplo_ingles",
  "etiquetas_ingles",
  "nombres_propios",
];

const escapeCsv = (value) => {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export function buildFlashcardsCsv(sourceRows = rows, currentCsv = "") {
  for (const [index, row] of sourceRows.entries()) {
    if (row.length !== header.length - 5) {
      throw new Error(`Fila ${index + 1}: se esperaban ${header.length - 5} campos y hay ${row.length}`);
    }
    const expectedId = `FC${String(index + 1).padStart(3, "0")}`;
    if (row[0] !== expectedId) {
      throw new Error(`Fila ${index + 1}: ID esperado ${expectedId}; actual ${row[0]}. Conserva el orden existente y añade tarjetas solo al final.`);
    }
  }

  if (currentCsv) {
    const current = Papa.parse(currentCsv, { header: true, skipEmptyLines: true });
    if (current.errors.length > 0) {
      throw new Error(`No se pudo validar el CSV actual: ${current.errors[0].message}`);
    }
    if (current.data.length > sourceRows.length) {
      throw new Error("No se pueden eliminar tarjetas sin una migración explícita de los IDs guardados.");
    }
    for (const [index, card] of current.data.entries()) {
      if (sourceRows[index][0] !== card.id) {
        throw new Error(`Fila ${index + 1}: ID existente ${card.id}; actual ${sourceRows[index][0]}. Conserva las identidades guardadas.`);
      }
    }
  }

  return [
    header,
    ...sourceRows.map(([id, ...row]) => {
      const english = englishById.get(id);
      if (!english || english.length !== 4 || english.some((field) => !field)) {
        throw new Error(`Falta contenido en inglés completo en ${id}.`);
      }
      return [id, ...row, ...english, properNamesById.get(id) ?? ""];
    }),
  ].map((row) => row.map(escapeCsv).join(",")).join("\n") + "\n";
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === invokedPath) {
  const currentCsv = await fs.readFile(outputPath, "utf8").catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return "";
  });
  await fs.writeFile(outputPath, buildFlashcardsCsv(rows, currentCsv), "utf8");
  console.log(`Escritas ${rows.length} tarjetas en ${outputPath.pathname}`);
}
